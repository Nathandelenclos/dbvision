// Lists the changes in a pull request diff that need the `human-approved` label.
// Usage: gh pr diff <number> | SCRIPTS_CHANGED=true|false APPROVED=true|false ACTION=<event action> node .github/scripts/risk-gate.ts
import { appendFileSync, readFileSync } from "node:fs";

// Keep in sync with "Risk gate" in docs/development/workflow.md.
const SENSITIVE_PATHS = [
	/^\.github\//,
	/^src\/server\/(auth|crypto)/,
	/^drizzle\//,
	/^(vite\.config\.ts|biome\.json|tsconfig\.json|lefthook\.yml|cliff\.toml)$/,
	/^commitlint\.config\./,
];
const TEST_FILE = /\.test\.tsx?$/;
const SKIP_OR_ONLY = /\.(skip|only)\s*\(/;

export type FileChange = {
	from: string | null;
	to: string | null;
	added: string[];
};

export function parseDiff(diff: string): FileChange[] {
	const files: FileChange[] = [];
	let current: FileChange | undefined;
	let inHunk = false;
	for (const line of diff.split("\n")) {
		const header = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(line);
		if (header) {
			current = { from: header[1] ?? null, to: header[2] ?? null, added: [] };
			files.push(current);
			inHunk = false;
			continue;
		}
		if (!current) continue;
		if (line.startsWith("@@")) {
			inHunk = true;
		} else if (inHunk) {
			if (line.startsWith("+")) current.added.push(line.slice(1));
		} else if (line.startsWith("new file mode")) {
			current.from = null;
		} else if (line.startsWith("deleted file mode")) {
			current.to = null;
		}
	}
	return files;
}

export function findRisks(
	files: FileChange[],
	scriptsChanged: boolean,
): string[] {
	if (files.length === 0)
		return ["no file found in the diff: the gate cannot check it"];
	const risks: string[] = [];
	for (const { from, to, added } of files) {
		for (const path of new Set([from, to])) {
			if (path && SENSITIVE_PATHS.some((pattern) => pattern.test(path))) {
				risks.push(`${path}: sensitive path`);
			}
		}
		if (from && TEST_FILE.test(from) && !(to && TEST_FILE.test(to))) {
			risks.push(`${from}: test file deleted`);
		}
		if (to && TEST_FILE.test(to)) {
			for (const line of added.filter((l) => SKIP_OR_ONLY.test(l))) {
				risks.push(`${to}: adds skip or only: ${line.trim()}`);
			}
		}
	}
	if (scriptsChanged) risks.push("package.json: scripts changed");
	return risks;
}

export type Decision = {
	pass: boolean;
	removeLabel: boolean;
	messages: string[];
};

// The label approves the code the maintainer reviewed: new commits on a risky PR revoke it.
export function decide(
	risks: string[],
	approved: boolean,
	action: string,
): Decision {
	if (risks.length === 0)
		return { pass: true, removeLabel: false, messages: ["No risky change."] };
	const errors = risks.map((risk) => `::error::${risk}`);
	if (approved && action === "synchronize") {
		return {
			pass: false,
			removeLabel: true,
			messages: [
				...errors,
				"::error::New commits on a risky pull request: the human-approved label is removed. The maintainer must review them and add the label again.",
			],
		};
	}
	if (approved) {
		return {
			pass: true,
			removeLabel: false,
			messages: ["Risky changes approved with the human-approved label."],
		};
	}
	return {
		pass: false,
		removeLabel: false,
		messages: [
			...errors,
			"These changes need the maintainer's human-approved label.",
		],
	};
}

function flag(name: string): boolean {
	const value = process.env[name];
	if (value !== "true" && value !== "false") {
		throw new Error(`${name} must be true or false`);
	}
	return value === "true";
}

if (import.meta.main) {
	const action = process.env.ACTION;
	if (!action) throw new Error("ACTION must be set");
	const risks = findRisks(
		parseDiff(readFileSync(0, "utf8")),
		flag("SCRIPTS_CHANGED"),
	);
	const { pass, removeLabel, messages } = decide(
		risks,
		flag("APPROVED"),
		action,
	);
	for (const message of messages) console.log(message);
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `remove-label=${removeLabel}\n`);
	}
	if (!pass) process.exitCode = 1;
}
