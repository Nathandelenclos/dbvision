import { globSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, posix, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { type ESTree, parseSync, Visitor } from "vite";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const sharedServerFolders = new Set([
	"auth",
	"crypto",
	"db",
	"http",
	"testing",
]);
const blockedLayers: Readonly<Record<string, readonly string[]>> = {
	domain: ["application", "infrastructure", "http"],
	application: ["infrastructure", "http"],
	http: ["infrastructure"],
};

function importsOf(file: string, source: string): string[] {
	const { program, errors } = parseSync(file, source);
	expect(errors, file).toEqual([]);
	const imports = new Set<string>();

	function add(node: ESTree.Node | null | undefined) {
		if (node?.type === "Literal" && typeof node.value === "string")
			imports.add(node.value);
		if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
			const value = node.quasis[0]?.value.cooked;
			if (value != null) imports.add(value);
		}
	}

	new Visitor({
		ImportDeclaration: (node) => add(node.source),
		ExportAllDeclaration: (node) => add(node.source),
		ExportNamedDeclaration: (node) => add(node.source),
		ImportExpression: (node) => add(node.source),
		TSImportType: (node) => add(node.source),
		TSExternalModuleReference: (node) => add(node.expression),
		CallExpression: (node) => {
			if (node.callee.type === "Identifier" && node.callee.name === "require")
				add(node.arguments[0]);
		},
	}).visit(program);

	return [...imports];
}

function serverLocation(file: string) {
	const [folder = "", layer = "", ...rest] = file
		.slice("src/server/".length)
		.split("/");
	const slice = layer && !sharedServerFolders.has(folder) ? folder : undefined;
	return {
		folder,
		slice,
		layer: slice ? layer : folder,
		entry: rest.join("/"),
	};
}

function violation(file: string, specifier: string): string | undefined {
	const server = file.startsWith("src/server/")
		? serverLocation(file)
		: undefined;
	const local = specifier.startsWith(".") || specifier.startsWith("/");
	if (!local) {
		if (
			server?.slice === "tools" &&
			/^(?:@modelcontextprotocol\/|@ai-sdk\/|@better-auth\/|(?:ai|better-auth)(?:\/|$))/.test(
				specifier,
			)
		)
			return "tools import an SDK or auth package";
		const testRunner = /\.test\.tsx?$/.test(file) && specifier === "vitest";
		if (server?.layer === "domain" && !isBuiltin(specifier) && !testRunner)
			return "domain depends on an external package";
		return;
	}

	const target = (
		specifier.startsWith("/")
			? posix.normalize(specifier).slice(1)
			: posix.join(posix.dirname(file), specifier)
	)
		.replace(/[?#].*$/, "")
		.replace(/\.[cm]?[jt]sx?$/, "");

	if (server) {
		if (!target.startsWith("src/server/")) {
			if (server.layer === "domain")
				return "domain imports code outside the server";
			return;
		}

		if (server.slice === "tools" && /^src\/server\/auth(?:\/|$)/.test(target))
			return "tools import server auth";

		const imported = serverLocation(target);
		if (
			target === "src/server/target-databases/infrastructure/registry" &&
			file !== "src/server/app.ts" &&
			file !== "src/server/main.ts" &&
			!file.endsWith(".test.ts")
		)
			return "production access to the engine registry bypasses composition";
		if (blockedLayers[server.layer]?.includes(imported.layer))
			return `${server.layer} imports ${imported.layer}`;
		if (
			server.layer === "domain" &&
			imported.folder !== "crypto" &&
			(imported.slice !== server.slice || imported.layer !== "domain")
		)
			return "domain imports outside its own domain and the shared kernel";
		if (
			server.slice &&
			imported.folder === "db" &&
			server.layer !== "infrastructure"
		)
			return "slice imports metadata storage outside infrastructure";
		if (server.slice && imported.slice && server.slice !== imported.slice) {
			const publicContract =
				(imported.layer === "application" || imported.layer === "domain") &&
				(imported.entry === "index" ||
					(imported.slice === "target-databases" &&
						imported.layer === "domain" &&
						imported.entry === "port"));
			if (!publicContract) return "slice imports another slice's internals";
		}
		return;
	}

	const sourceFeature = /^src\/client\/features\/([^/]+)\//.exec(file)?.[1];
	const targetFeature = /^src\/client\/features\/([^/]+)(?:\/(.*))?$/.exec(
		target,
	);
	if (
		sourceFeature &&
		targetFeature &&
		sourceFeature !== targetFeature[1] &&
		targetFeature[2] &&
		targetFeature[2] !== "index"
	)
		return "feature imports another feature's internals";
}

it("keeps dependencies within the layer and slice boundaries", () => {
	const files = globSync(
		["src/server/**/*.{ts,tsx}", "src/client/**/*.{ts,tsx}"],
		{
			cwd: root,
		},
	).map((file) => file.split(sep).join("/"));

	// A glob that matches nothing would pass without checking anything.
	expect(files.some((file) => file.startsWith("src/server/"))).toBe(true);
	expect(files.some((file) => file.startsWith("src/client/"))).toBe(true);

	const violations = files.sort().flatMap((file) =>
		importsOf(file, readFileSync(join(root, file), "utf8")).flatMap(
			(specifier) => {
				const reason = violation(file, specifier);
				return reason ? [`${file} imports ${specifier} (${reason})`] : [];
			},
		),
	);

	expect(violations).toEqual([]);
});

it("reads type imports, re-exports and literal dynamic imports without matching comments", () => {
	expect(
		importsOf(
			"example.tsx",
			`
		// import "ignored";
		import type { Connection } from "./port.ts";
		export { query } from "./query.ts";
		type Driver = import("./driver.ts").Driver;
		const lazy = () => import(\`./lazy.tsx\`);
		const page = <main />;
	`,
		),
	).toEqual(["./port.ts", "./query.ts", "./driver.ts", "./lazy.tsx"]);
});

it.each([
	["server/a/domain/model.ts", "../application/query.ts"],
	["server/a/domain/model.ts", "../infrastructure/adapter.ts"],
	["server/a/domain/model.ts", "../http/router.ts"],
	["server/a/domain/model.ts", "drizzle-orm/sqlite-core"],
	["server/a/application/query.ts", "../infrastructure/adapter.ts"],
	["server/a/application/query.ts", "../http/router.ts"],
	["server/a/http/router.ts", "../infrastructure/adapter.ts"],
	["server/a/infrastructure/adapter.ts", "../../b/infrastructure/adapter.ts"],
	["server/a/application/query.ts", "../../b/domain/entity.ts"],
	["server/a/application/query.ts", "../../db/index.ts"],
	["server/bypass.ts", "./target-databases/infrastructure/registry.ts"],
	[
		"server/tools/application/catalog.ts",
		"@modelcontextprotocol/sdk/server/mcp.js",
	],
	["server/tools/application/catalog.ts", "ai"],
	["server/tools/infrastructure/connections.ts", "@ai-sdk/openai"],
	["server/tools/application/catalog.ts", "../../auth/auth.ts"],
	["server/tools/application/catalog.ts", "../../auth/application/index.ts"],
	["server/tools/application/catalog.ts", "better-auth"],
	["client/features/a/page.tsx", "../b/internal.tsx"],
])("rejects a forbidden dependency from %s to %s", (file, specifier) => {
	expect(violation(`src/${file}`, specifier)).toBeDefined();
});

it.each([
	["server/a/domain/model.test.ts", "vitest"],
	["server/a/domain/model.ts", "./value.ts"],
	["server/a/application/query.ts", "../../target-databases/domain/port.ts"],
	["server/a/infrastructure/adapter.ts", "../../db/index.ts"],
	["server/a/http/router.ts", "../../b/application/index.ts"],
	["server/main.ts", "./b/infrastructure/adapter.ts"],
	["client/features/a/page.tsx", "../b/index.ts"],
	["client/features/a/page.tsx", "../b"],
	["client/features/a/page.tsx", "./internal.tsx"],
])("allows a dependency from %s to %s", (file, specifier) => {
	expect(violation(`src/${file}`, specifier)).toBeUndefined();
});
