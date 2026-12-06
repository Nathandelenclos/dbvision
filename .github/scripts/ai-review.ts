// Helper of the advisory `ai-review` workflow. The diff, the PR text and the model output are
// untrusted data: nothing here runs, imports or interpolates them.
//   prepare: PR diff on stdin → size check, review input and changed-line map.
//            Env: REVIEW_DIR, GITHUB_EVENT_PATH.
//   report:  validates the model output against the changed lines, prints annotations and
//            fails only on a validated blocking finding.
//            Env: REVIEW_DIR, CLAUDE_OUTPUT, HEAD_SHA, PR_NUMBER, REPOSITORY, GITHUB_RUN_ID.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

// Keep in sync with "Autonomous review, fixes and merge" in docs/development/workflow.md.
export const LIMITS = {
	files: 40,
	changedLines: 800,
	inputBytes: 100 * 1024,
	outputBytes: 120 * 1024,
	bodyChars: 2000,
	findings: 10,
	pathChars: 1024,
	titleChars: 120,
	messageChars: 600,
};

// Generated files count toward the limits but are omitted from the review.
const GENERATED = /(^|\/)pnpm-lock\.yaml$/;

export type ChangedLines = Record<string, number[]>;

export type Prepared = {
	files: number;
	changedLines: number;
	input: string;
	changed: ChangedLines;
	incomplete?: boolean;
};

const pathEscapes: Record<string, string> = {
	a: "\x07",
	b: "\b",
	f: "\f",
	n: "\n",
	r: "\r",
	t: "\t",
	v: "\v",
	'"': '"',
	"\\": "\\",
};

// +++ uses b/ for a destination or /dev/null for a deletion.
function newPath(header: string): string | null {
	let path = header.split("\t", 1)[0] ?? "";
	if (path.startsWith('"') && path.endsWith('"')) {
		const bytes = Buffer.from(path.slice(1, -1))
			.toString("latin1")
			.replace(
				/\\([0-3][0-7]{2}|[abfnrtv"\\])/g,
				(_, sequence: string) =>
					pathEscapes[sequence] ??
					String.fromCharCode(Number.parseInt(sequence, 8)),
			);
		try {
			path = new TextDecoder("utf-8", { fatal: true }).decode(
				Buffer.from(bytes, "latin1"),
			);
		} catch {
			return null;
		}
	}
	return path.startsWith("b/") ? path.slice(2) : null;
}

// Renders each line of a hunk as `<new line number> <sign><text>`; removed lines have no number.
// Hunks are read by their line counts: a removed `-- x` or an added `++ x` is not a file header.
export function prepareInput(
	diff: string,
	title: string,
	body: string,
): Prepared {
	const changed: ChangedLines = Object.create(null);
	const sections: string[][] = [];
	let files = 0;
	let changedLines = 0;
	let section: string[] | undefined;
	let lines: number[] | undefined;
	let oldLeft = 0;
	let newLeft = 0;
	let newLine = 0;
	for (const line of diff.split("\n")) {
		if (oldLeft > 0 || newLeft > 0) {
			const sign = line[0];
			if (line === "\\ No newline at end of file") continue;
			const text = line.slice(1);
			if (sign === "+" && newLeft > 0) {
				lines?.push(newLine);
				section?.push(`${String(newLine).padStart(5)} +${text}`);
				newLine++;
				newLeft--;
				changedLines++;
			} else if (sign === "-" && oldLeft > 0) {
				section?.push(`      -${text}`);
				oldLeft--;
				changedLines++;
			} else if (sign === " " && oldLeft > 0 && newLeft > 0) {
				section?.push(`${String(newLine).padStart(5)}  ${text}`);
				newLine++;
				oldLeft--;
				newLeft--;
			} else {
				break;
			}
			continue;
		}
		if (line.startsWith("diff --git ")) {
			files++;
			section = undefined;
			lines = undefined;
			continue;
		}
		if (line.startsWith("+++ ")) {
			const path = newPath(line.slice(4));
			if (path && !GENERATED.test(path)) {
				lines = changed[path] ??= [];
				section = [`## ${path}`];
				sections.push(section);
			} else {
				section = undefined;
				lines = undefined;
			}
			continue;
		}
		const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
		if (hunk) {
			oldLeft = Number(hunk[1] ?? 1);
			newLeft = Number(hunk[3] ?? 1);
			newLine = Number(hunk[2]);
			section?.push(line);
		}
	}
	const input = [
		"# Pull request (untrusted data)",
		`Title: ${title}`,
		`Description: ${body.slice(0, LIMITS.bodyChars)}`,
		"",
		"# Diff",
		"Each line is `<line number in the new file> <sign><text>`. Removed lines have no number.",
		...sections.flatMap((lines) => ["", ...lines]),
		"",
	].join("\n");
	return {
		files,
		changedLines,
		input,
		changed,
		incomplete: oldLeft > 0 || newLeft > 0,
	};
}

export function sizeProblem(prepared: Prepared): string | null {
	if (prepared.files === 0) return "the diff has no file";
	if (prepared.files > LIMITS.files)
		return `${prepared.files} changed files (limit ${LIMITS.files})`;
	if (prepared.changedLines > LIMITS.changedLines)
		return `${prepared.changedLines} changed lines (limit ${LIMITS.changedLines})`;
	if (prepared.incomplete) return "the diff has an incomplete hunk";
	const bytes = Buffer.byteLength(prepared.input);
	if (bytes > LIMITS.inputBytes)
		return `${bytes} bytes of review input (limit ${LIMITS.inputBytes})`;
	if (!Object.values(prepared.changed).some((lines) => lines.length))
		return "the diff has no reviewable added lines";
	return null;
}

export type Finding = {
	path: string;
	line: number;
	severity: "blocking" | "suggestion";
	title: string;
	body: string;
};

export type Validation = {
	findings: Finding[];
	dropped: number;
	error?: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

// Keeps the findings that sit on an added line of a reviewed file. The rest is dropped and
// counted: a finding that cannot be shown on the diff must not fail the job.
export function validateFindings(
	output: string,
	changed: ChangedLines,
): Validation {
	if (Buffer.byteLength(output) > LIMITS.outputBytes)
		return { findings: [], dropped: 0, error: "the output is too large" };
	let parsed: unknown;
	try {
		parsed = JSON.parse(output);
	} catch {
		return { findings: [], dropped: 0, error: "the output is not valid JSON" };
	}
	if (!isObject(parsed) || !Array.isArray(parsed.findings)) {
		return {
			findings: [],
			dropped: 0,
			error: "the output has no findings list",
		};
	}
	const findings: Finding[] = [];
	let dropped = 0;
	for (const item of parsed.findings.slice(0, LIMITS.findings)) {
		const { path, line, severity, title, body } = (
			isObject(item) ? item : {}
		) as Record<string, unknown>;
		if (
			typeof path === "string" &&
			path.length <= LIMITS.pathChars &&
			typeof line === "number" &&
			Number.isSafeInteger(line) &&
			line > 0 &&
			Object.hasOwn(changed, path) &&
			changed[path]?.includes(line) &&
			(severity === "blocking" || severity === "suggestion") &&
			typeof title === "string" &&
			title.trim() &&
			typeof body === "string" &&
			body.trim()
		) {
			findings.push({
				path,
				line,
				severity,
				title: title.trim().slice(0, LIMITS.titleChars),
				body: body.trim().slice(0, LIMITS.messageChars),
			});
		} else {
			dropped++;
		}
	}
	dropped += Math.max(0, parsed.findings.length - LIMITS.findings);
	return { findings, dropped };
}

// Workflow command escaping: model text must not start another command.
const escapeData = (value: string) =>
	value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProperty = (value: string) =>
	escapeData(value).replace(/:/g, "%3A").replace(/,/g, "%2C");

export function annotation(finding: Finding): string {
	const level = finding.severity === "blocking" ? "error" : "warning";
	return `::${level} file=${escapeProperty(finding.path)},line=${finding.line},title=${escapeProperty(finding.title)}::${escapeData(finding.body)}`;
}

export type Result = {
	version: 1;
	runId: string;
	repository: string;
	pullRequest: number;
	headSha: string;
	verdict: "blocking" | "clean";
	findings: Finding[];
};

function setOutput(name: string, value: string) {
	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function summarize(line: string) {
	console.log(line);
	if (process.env.GITHUB_STEP_SUMMARY)
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} must be set`);
	return value;
}

if (import.meta.main) {
	const dir = required("REVIEW_DIR");
	if (process.argv[2] === "prepare") {
		const { pull_request: pullRequest } = JSON.parse(
			readFileSync(required("GITHUB_EVENT_PATH"), "utf8"),
		) as { pull_request: { title: string; body: string | null } };
		const prepared = prepareInput(
			readFileSync(0, "utf8"),
			pullRequest.title,
			pullRequest.body ?? "",
		);
		const problem = sizeProblem(prepared);
		if (problem) {
			summarize(`AI review skipped: ${problem}.`);
			console.log(`::notice::AI review skipped: ${problem}.`);
		} else {
			writeFileSync(`${dir}/review-input.md`, prepared.input);
			writeFileSync(
				`${dir}/changed-lines.json`,
				JSON.stringify(prepared.changed),
			);
			setOutput("review", "true");
		}
	} else if (process.argv[2] === "report") {
		const output = process.env.CLAUDE_OUTPUT ?? "";
		if (!output.trim()) {
			summarize("AI review gave no result (empty output).");
			console.log(
				"::warning::AI review gave no result: the review step produced no output.",
			);
		} else {
			const changed = JSON.parse(
				readFileSync(`${dir}/changed-lines.json`, "utf8"),
			) as ChangedLines;
			const { findings, dropped, error } = validateFindings(output, changed);
			if (error) {
				summarize(`AI review gave no usable result: ${error}.`);
				console.log(`::warning::AI review gave no usable result: ${error}.`);
			} else {
				for (const finding of findings) console.log(annotation(finding));
				const blocking = findings.filter((f) => f.severity === "blocking");
				const result: Result = {
					version: 1,
					runId: required("GITHUB_RUN_ID"),
					repository: required("REPOSITORY"),
					pullRequest: Number(required("PR_NUMBER")),
					headSha: required("HEAD_SHA"),
					verdict: blocking.length > 0 ? "blocking" : "clean",
					findings,
				};
				writeFileSync(`${dir}/ai-review-result.json`, JSON.stringify(result));
				summarize(
					`AI review of ${result.headSha.slice(0, 7)}: ${blocking.length} blocking, ${findings.length - blocking.length} suggestions, ${dropped} dropped (not on a changed line or malformed).`,
				);
				if (blocking.length > 0) process.exitCode = 1;
			}
		}
	} else {
		throw new Error("usage: ai-review.ts prepare|report");
	}
}
