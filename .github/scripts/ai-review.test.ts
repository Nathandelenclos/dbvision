import { describe, expect, it } from "vitest";
import {
	annotation,
	LIMITS,
	prepareInput,
	sizeProblem,
	validateFindings,
} from "./ai-review.ts";

const diff = [
	"diff --git a/src/a.ts b/src/a.ts",
	"index 111..222 100644",
	"--- a/src/a.ts",
	"+++ b/src/a.ts",
	"@@ -1,3 +1,4 @@",
	" const one = 1;",
	"-const two = 2;",
	"+const two = 3;",
	"+++ not a header, an added line",
	" const three = 3;",
	"@@ -10 +11 @@",
	"-old",
	"\\ No newline at end of file",
	"+new",
	"diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml",
	"--- a/pnpm-lock.yaml",
	"+++ b/pnpm-lock.yaml",
	"@@ -1 +1 @@",
	"-a",
	"+b",
	"diff --git a/gone.ts b/gone.ts",
	"deleted file mode 100644",
	"--- a/gone.ts",
	"+++ /dev/null",
	"@@ -1 +0,0 @@",
	"-bye",
	"diff --git a/logo.png b/logo.png",
	"Binary files a/logo.png and b/logo.png differ",
	"",
].join("\n");

describe("prepareInput", () => {
	const prepared = prepareInput(diff, "feat: a title", "A description");

	it("maps the added lines of each reviewed file", () => {
		expect(prepared.changed).toEqual({ "src/a.ts": [2, 3, 11] });
	});

	it("reads hunks by their counts, not by header look-alikes", () => {
		expect(prepared.input).toContain("    3 +++ not a header, an added line");
		expect(prepared.input).toContain("      -const two = 2;");
		expect(prepared.input).toContain("   11 +new");
		expect(prepared.input).not.toContain("No newline");
	});

	it("counts every file and text change, including files omitted from review", () => {
		expect(prepared.files).toBe(4);
		expect(prepared.changedLines).toBe(8);
		expect(prepared.input).not.toContain("pnpm-lock.yaml");
		expect(prepared.input).not.toContain("gone.ts");
	});

	it("keeps literal filenames and decodes Git-quoted UTF-8 paths", () => {
		const prepared = prepareInput(
			[
				"diff --git a/__proto__ b/__proto__",
				"+++ b/__proto__",
				"@@ -0,0 +1 @@",
				"+new",
				'diff --git "a/caf\\303\\251.ts" "b/caf\\303\\251.ts"',
				'+++ "b/caf\\303\\251.ts"',
				"@@ -0,0 +1 @@",
				"+new",
			].join("\n"),
			"",
			"",
		);
		expect(
			Object.getOwnPropertyDescriptor(prepared.changed, "__proto__")?.value,
		).toEqual([1]);
		expect(prepared.changed["café.ts"]).toEqual([1]);
	});

	it("skips a truncated hunk", () => {
		const input = "diff --git a/a b/a\n+++ b/a\n@@ -0,0 +1,2 @@\n+one\n";
		expect(sizeProblem(prepareInput(input, "", ""))).toMatch(/incomplete/);
	});

	it("puts the pull request text in the untrusted section, truncated", () => {
		expect(prepared.input).toContain("Title: feat: a title");
		const long = prepareInput(diff, "t", "x".repeat(LIMITS.bodyChars + 50));
		expect(long.input).toContain(
			`Description: ${"x".repeat(LIMITS.bodyChars)}\n`,
		);
	});
});

describe("sizeProblem", () => {
	const ok = {
		files: 1,
		changedLines: 1,
		input: "x",
		changed: { "a.ts": [1] },
	};

	it("accepts a small change", () => {
		expect(sizeProblem(ok)).toBeNull();
	});

	it("reports each limit", () => {
		expect(sizeProblem({ ...ok, files: 0 })).toMatch(/no file/);
		expect(sizeProblem({ ...ok, files: LIMITS.files + 1 })).toMatch(
			/changed files/,
		);
		expect(
			sizeProblem({ ...ok, changedLines: LIMITS.changedLines + 1 }),
		).toMatch(/changed lines/);
		expect(
			sizeProblem({ ...ok, input: "x".repeat(LIMITS.inputBytes + 1) }),
		).toMatch(/bytes/);
		expect(sizeProblem({ ...ok, changed: { "a.ts": [] } })).toMatch(
			/no reviewable added lines/,
		);
	});

	it("accepts the limits themselves", () => {
		expect(
			sizeProblem({
				...ok,
				files: LIMITS.files,
				changedLines: LIMITS.changedLines,
				input: "x".repeat(LIMITS.inputBytes),
			}),
		).toBeNull();
	});
});

describe("validateFindings", () => {
	const changed = { "src/a.ts": [2, 3] };
	const finding = {
		path: "src/a.ts",
		line: 2,
		severity: "blocking",
		title: " Wrong value ",
		body: "The constant should stay 2.",
	};
	const validate = (findings: unknown[]) =>
		validateFindings(JSON.stringify({ findings }), changed);

	it("keeps a finding on a changed line and trims it", () => {
		expect(validate([finding])).toEqual({
			findings: [{ ...finding, title: "Wrong value" }],
			dropped: 0,
		});
	});

	it("drops findings outside the changed lines or files, or malformed", () => {
		const result = validate([
			{ ...finding, line: 1 },
			{ ...finding, path: "src/other.ts" },
			{ ...finding, severity: "critical" },
			{ ...finding, title: "  " },
			{ ...finding, line: "2" },
			"text",
			null,
		]);
		expect(result).toEqual({ findings: [], dropped: 7 });
	});

	it("truncates long text", () => {
		const [kept] = validate([
			{ ...finding, title: "t".repeat(500), body: "b".repeat(5000) },
		]).findings;
		expect(kept?.title).toHaveLength(LIMITS.titleChars);
		expect(kept?.body).toHaveLength(LIMITS.messageChars);
	});

	it("bounds the number of findings", () => {
		const result = validate(Array.from({ length: 25 }, () => finding));
		expect(result.findings).toHaveLength(LIMITS.findings);
		expect(result.dropped).toBe(15);
	});

	it("rejects inherited properties and out-of-budget output", () => {
		expect(validate([{ ...finding, path: "constructor" }])).toEqual({
			findings: [],
			dropped: 1,
		});
		expect(
			validateFindings(" ".repeat(LIMITS.outputBytes + 1), changed).error,
		).toMatch(/too large/);
	});

	it("reports an output that is not a findings list", () => {
		for (const output of ["", "not json", "[]", "{}", '{"findings":"x"}']) {
			expect(validateFindings(output, changed).error).toBeDefined();
		}
	});
});

describe("annotation", () => {
	it("maps the severity to the workflow command level", () => {
		const base = { path: "a.ts", line: 4, title: "T", body: "B" };
		expect(annotation({ ...base, severity: "blocking" })).toBe(
			"::error file=a.ts,line=4,title=T::B",
		);
		expect(annotation({ ...base, severity: "suggestion" })).toBe(
			"::warning file=a.ts,line=4,title=T::B",
		);
	});

	it("keeps model text from starting another command or property", () => {
		const text = annotation({
			path: "a,b.ts",
			line: 1,
			severity: "suggestion",
			title: "x::y,z",
			body: "100%\n::error::forged\r",
		});
		expect(text).toBe(
			"::warning file=a%2Cb.ts,line=1,title=x%3A%3Ay%2Cz::100%25%0A::error::forged%0D",
		);
		expect(text.split("\n")).toHaveLength(1);
	});
});
