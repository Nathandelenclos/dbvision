// Lists the changes in a pull request diff that need the `human-approved` label.
// Usage: gh pr diff <number> | PR_TITLE=… PR_BODY=… COMMITS_FILE=… COMMIT_COUNT=… SCRIPTS_CHANGED=… ACTION=… LABEL=… LABEL_PRESENT=… APPROVED_FOR_HEAD=… SENDER_IS_OWNER=… node .github/scripts/risk-gate.ts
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

// A `diff --git` header is ambiguous when a path contains " b/". Both of its paths are equal
// unless the file is renamed or copied, and then the rename or copy lines give the exact paths.
function headerPath(rest: string): string | null {
	for (const [open, separator, close] of [
		["a/", " b/", ""],
		['"a/', '" "b/', '"'],
	] as const) {
		const size =
			(rest.length - open.length - separator.length - close.length) / 2;
		const path = rest.slice(open.length, open.length + size);
		if (rest === `${open}${path}${separator}${path}${close}`) return path;
	}
	return null;
}

const unquote = (path: string) =>
	path.startsWith('"') && path.endsWith('"') ? path.slice(1, -1) : path;

export function parseDiff(diff: string): FileChange[] {
	const files: FileChange[] = [];
	let current: FileChange | undefined;
	let inHunk = false;
	for (const line of diff.split("\n")) {
		if (line.startsWith("diff --git ")) {
			const path = headerPath(line.slice("diff --git ".length));
			current = { from: path, to: path, added: [] };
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
		} else {
			const moved = /^(?:rename|copy) (from|to) (.+)$/.exec(line);
			if (moved?.[1] === "from") current.from = unquote(moved[2] ?? "");
			if (moved?.[1] === "to") current.to = unquote(moved[2] ?? "");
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
		if (!from && !to) {
			risks.push("a diff entry has no readable path: the gate cannot check it");
			continue;
		}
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

// Conventional Commits: `!` before the colon of the header, or a BREAKING CHANGE footer.
const BREAKING_HEADER = /^\w+(\([^)]*\))?!:/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE:/m;

// The squash commit on main is the PR title and body, so they decide the version bump.
// A breaking commit must not hide behind a neutral title either.
export function findBreakingChange(
	title: string,
	body: string,
	commitMessages: string[],
): string | null {
	if (BREAKING_HEADER.test(title))
		return "the pull request title declares a breaking change";
	if (BREAKING_FOOTER.test(body))
		return "the pull request body has a BREAKING CHANGE footer";
	const index = commitMessages.findIndex((message) => {
		const [header = "", ...rest] = message.split("\n");
		return (
			BREAKING_HEADER.test(header) || BREAKING_FOOTER.test(rest.join("\n"))
		);
	});
	return index === -1 ? null : `commit ${index + 1} declares a breaking change`;
}

export const APPROVAL_LABEL = "human-approved";

export type Event = {
	action: string;
	// Label added or removed by a labeled or unlabeled event, else "".
	label: string;
	// The label is on the pull request now.
	labelPresent: boolean;
	// The head commit carries this workflow's approval status for the current base branch.
	approvedForHead: boolean;
	// The event was sent by the repository owner, the maintainer.
	senderIsOwner: boolean;
};

export type Decision = {
	pass: boolean;
	removeLabel: boolean;
	// Record an approval status on the head commit.
	recordApproval: boolean;
	messages: string[];
};

// A risky PR passes only while the label is present AND the head commit carries an approval
// recorded for the current base when the maintainer added the label. New commits or a new
// base void it, whatever happened to earlier runs.
export function decide(risks: string[], event: Event): Decision {
	const addedNow = event.action === "labeled" && event.label === APPROVAL_LABEL;
	const recordApproval = addedNow && event.senderIsOwner;
	const approved =
		event.labelPresent && (event.approvedForHead || recordApproval);
	if (risks.length === 0) {
		return {
			pass: true,
			removeLabel: false,
			recordApproval,
			messages: ["No risky change."],
		};
	}
	if (approved) {
		return {
			pass: true,
			removeLabel: false,
			recordApproval,
			messages: [
				"Risky changes approved with the human-approved label for this commit.",
			],
		};
	}
	const errors = risks.map((risk) => `::error::${risk}`);
	if (event.labelPresent) {
		const reason =
			addedNow && !event.senderIsOwner
				? "only the repository owner can approve"
				: "it was given for other commits or another base";
		return {
			pass: false,
			removeLabel: true,
			recordApproval,
			messages: [
				...errors,
				`::error::The human-approved label is removed: ${reason}. The maintainer must review the changes and add the label again.`,
			],
		};
	}
	return {
		pass: false,
		removeLabel: false,
		recordApproval,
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
	const {
		ACTION: action,
		PR_TITLE: title,
		COMMITS_FILE: commitsFile,
	} = process.env;
	if (!action) throw new Error("ACTION must be set");
	if (!title) throw new Error("PR_TITLE must be set");
	if (!commitsFile) throw new Error("COMMITS_FILE must be set");
	const commitCount = process.env.COMMIT_COUNT ?? "";
	if (!/^\d+$/.test(commitCount)) throw new Error("COMMIT_COUNT must be set");
	const risks = findRisks(
		parseDiff(readFileSync(0, "utf8")),
		flag("SCRIPTS_CHANGED"),
	);
	// One JSON-encoded commit message per line.
	const commitMessages = readFileSync(commitsFile, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => String(JSON.parse(line)));
	const breaking = findBreakingChange(
		title,
		process.env.PR_BODY ?? "",
		commitMessages,
	);
	if (breaking) risks.push(breaking);
	// The commits API lists at most 250 commits; a push during the run also changes the count.
	if (commitMessages.length !== Number(commitCount)) {
		risks.push(
			`read ${commitMessages.length} of ${commitCount} commits: the gate cannot check them`,
		);
	}
	const decision = decide(risks, {
		action,
		label: process.env.LABEL ?? "",
		labelPresent: flag("LABEL_PRESENT"),
		approvedForHead: flag("APPROVED_FOR_HEAD"),
		senderIsOwner: flag("SENDER_IS_OWNER"),
	});
	for (const message of decision.messages) console.log(message);
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(
			process.env.GITHUB_OUTPUT,
			`remove-label=${decision.removeLabel}\nrecord-approval=${decision.recordApproval}\n`,
		);
	}
	if (!decision.pass) process.exitCode = 1;
}
