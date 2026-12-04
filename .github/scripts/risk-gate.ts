// Lists the changes in a pull request diff that need the `human-approved` label.
// Usage: gh pr diff <number> | SCRIPTS_CHANGED=… ACTION=… LABEL=… LABEL_PRESENT=… APPROVED_FOR_HEAD=… BASE_CHANGED=… node .github/scripts/risk-gate.ts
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

export const APPROVAL_LABEL = "human-approved";

export type Event = {
	action: string;
	// Label added or removed by a labeled or unlabeled event, else "".
	label: string;
	labelPresent: boolean;
	// The workflow recorded a successful approval status on the head commit.
	approvedForHead: boolean;
	baseChanged: boolean;
};

export type Decision = {
	pass: boolean;
	removeLabel: boolean;
	// Approval status to record on the head commit, if any.
	approval: "success" | "failure" | null;
	messages: string[];
};

// The label approves the commit the maintainer reviewed: the approval is recorded as a
// commit status on that head, so new commits, a new base or a missed run never inherit it.
export function decide(risks: string[], event: Event): Decision {
	let approved = event.approvedForHead;
	let approval: Decision["approval"] = null;
	if (event.label === APPROVAL_LABEL && event.action === "labeled") {
		approved = true;
		approval = "success";
	} else if (
		(event.label === APPROVAL_LABEL && event.action === "unlabeled") ||
		(event.action === "edited" && event.baseChanged)
	) {
		approved = false;
		approval = "failure";
	}
	if (risks.length === 0) {
		return {
			pass: true,
			removeLabel: false,
			approval,
			messages: ["No risky change."],
		};
	}
	if (approved) {
		return {
			pass: true,
			removeLabel: false,
			approval,
			messages: [
				"Risky changes approved with the human-approved label for this commit.",
			],
		};
	}
	const errors = risks.map((risk) => `::error::${risk}`);
	if (event.labelPresent) {
		return {
			pass: false,
			removeLabel: true,
			approval,
			messages: [
				...errors,
				"::error::The human-approved label was given for other commits or another base: it is removed. The maintainer must review the changes and add the label again.",
			],
		};
	}
	return {
		pass: false,
		removeLabel: false,
		approval,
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
	const decision = decide(risks, {
		action,
		label: process.env.LABEL ?? "",
		labelPresent: flag("LABEL_PRESENT"),
		approvedForHead: flag("APPROVED_FOR_HEAD"),
		baseChanged: flag("BASE_CHANGED"),
	});
	for (const message of decision.messages) console.log(message);
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(
			process.env.GITHUB_OUTPUT,
			`remove-label=${decision.removeLabel}\napproval=${decision.approval ?? ""}\n`,
		);
	}
	if (!decision.pass) process.exitCode = 1;
}
