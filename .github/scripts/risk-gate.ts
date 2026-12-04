// Lists the changes in a pull request diff that need the `human-approved` label.
// Usage: gh pr diff <number> | SCRIPTS_CHANGED=true|false node .github/scripts/risk-gate.ts
import { readFileSync } from "node:fs";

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

if (import.meta.main) {
	const scriptsChanged = process.env.SCRIPTS_CHANGED;
	if (scriptsChanged !== "true" && scriptsChanged !== "false") {
		throw new Error("SCRIPTS_CHANGED must be true or false");
	}
	const risks = findRisks(
		parseDiff(readFileSync(0, "utf8")),
		scriptsChanged === "true",
	);
	for (const risk of risks) console.log(`::error::${risk}`);
	if (risks.length > 0) {
		console.log("These changes need the maintainer's human-approved label.");
		process.exitCode = 1;
	} else {
		console.log("No risky change.");
	}
}
