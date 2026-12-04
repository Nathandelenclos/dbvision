import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	decide,
	type Event,
	findBreakingChange,
	findRisks,
	parseDiff,
} from "./risk-gate.ts";

const fixture = (name: string) =>
	parseDiff(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));

describe("risk gate", () => {
	it("lets a routine change through", () => {
		expect(findRisks(fixture("routine.diff"), false)).toEqual([]);
	});

	it("flags sensitive paths", () => {
		expect(findRisks(fixture("sensitive-paths.diff"), false)).toEqual([
			".github/workflows/ci.yml: sensitive path",
			"src/server/auth/session.ts: sensitive path",
			"drizzle/0001_init.sql: sensitive path",
			"vite.config.ts: sensitive path",
		]);
	});

	it("flags deleted tests and added skip or only calls", () => {
		expect(findRisks(fixture("weakened-tests.diff"), false)).toEqual([
			"src/server/spa.test.ts: test file deleted",
			"src/client/App.test.tsx: test file deleted",
			'src/server/app.test.ts: adds skip or only: it.skip("answers health checks", () => {});',
			'src/server/app.test.ts: adds skip or only: describe.only("app", () => {});',
		]);
	});

	it("accepts a test file renamed to another test file", () => {
		expect(findRisks(fixture("renamed-test.diff"), false)).toEqual([]);
	});

	it("flags a change to the package.json scripts", () => {
		expect(findRisks(fixture("routine.diff"), true)).toEqual([
			"package.json: scripts changed",
		]);
	});

	it("reads exact paths when a path contains ' b/'", () => {
		expect(findRisks(fixture("ambiguous-paths.diff"), false)).toEqual([
			".github/workflows/evil.yml: sensitive path",
			".github/w\\303\\266rk.yml: sensitive path",
			"a diff entry has no readable path: the gate cannot check it",
		]);
	});

	it("fails closed on an empty or unreadable diff", () => {
		expect(findRisks(parseDiff(""), false)).toEqual([
			"no file found in the diff: the gate cannot check it",
		]);
	});

	describe("breaking change", () => {
		it.each([
			["feat!: drop the v1 API", ""],
			["feat(api)!: drop the v1 API", ""],
			["feat: drop the v1 API", "Why.\n\nBREAKING CHANGE: the v1 API is gone."],
			[
				"feat: drop the v1 API",
				"Why.\r\n\r\nBREAKING-CHANGE: the v1 API is gone.",
			],
		])("flags the pull request %j with body %j", (title, body) => {
			expect(findBreakingChange(title, body, [])).not.toBeNull();
		});

		it.each([
			["fix!: reject invalid input"],
			["feat: drop the v1 API\n\nBREAKING CHANGE: the v1 API is gone."],
		])("flags a commit %j behind a neutral title", (message) => {
			expect(
				findBreakingChange("feat: add a route", "", ["chore: tidy", message]),
			).toBe("commit 2 declares a breaking change");
		});

		it.each([
			["feat: add a route", "", ["feat: add a route"]],
			["feat: add a route", "This is not a breaking change.", []],
			["feat: add a route", "BREAKING CHANGE the colon is missing", []],
			["feat: mention feat!: in the subject", "", []],
			[
				"feat: add a route",
				"",
				["feat: add a route\n\nNo BREAKING CHANGE: here."],
			],
		])(
			"lets %j with body %j and commits %j through",
			(title, body, commits) => {
				expect(findBreakingChange(title, body, commits)).toBeNull();
			},
		);
	});

	describe("decision", () => {
		const risks = findRisks(fixture("sensitive-paths.diff"), false);
		const routine = findRisks(fixture("routine.diff"), false);
		const event = (overrides: Partial<Event> = {}): Event => ({
			action: "opened",
			label: "",
			labelPresent: false,
			approvedForHead: false,
			senderIsOwner: false,
			...overrides,
		});
		const ownerAddsLabel = event({
			action: "labeled",
			label: "human-approved",
			labelPresent: true,
			senderIsOwner: true,
		});

		it("passes a routine change without approval", () => {
			expect(decide(routine, event())).toMatchObject({
				pass: true,
				removeLabel: false,
				recordApproval: false,
			});
		});

		it("fails a risky change without the label", () => {
			expect(decide(risks, event())).toMatchObject({
				pass: false,
				removeLabel: false,
			});
		});

		it("approves the reviewed commit when the owner adds the label", () => {
			expect(decide(risks, ownerAddsLabel)).toMatchObject({
				pass: true,
				removeLabel: false,
				recordApproval: true,
			});
		});

		it("refuses a label added by someone other than the owner", () => {
			const decision = decide(risks, {
				...ownerAddsLabel,
				senderIsOwner: false,
			});
			expect(decision).toMatchObject({
				pass: false,
				removeLabel: true,
				recordApproval: false,
			});
			expect(decision.messages.at(-1)).toContain("only the repository owner");
		});

		it("keeps the approval for later events on the same commit and base", () => {
			expect(
				decide(
					risks,
					event({
						action: "labeled",
						label: "documentation",
						labelPresent: true,
						approvedForHead: true,
					}),
				),
			).toMatchObject({
				pass: true,
				removeLabel: false,
				recordApproval: false,
			});
		});

		it("removes the label and fails when new commits touch a risky path", () => {
			const decision = decide(
				risks,
				event({ action: "synchronize", labelPresent: true }),
			);
			expect(decision).toMatchObject({ pass: false, removeLabel: true });
			expect(decision.messages.at(-1)).toContain(
				"other commits or another base",
			);
		});

		it("fails closed when the label is present but no approval matches the head and base", () => {
			expect(
				decide(risks, event({ action: "edited", labelPresent: true })),
			).toMatchObject({ pass: false, removeLabel: true });
		});

		it("fails once the label is removed, even with an approval on the head", () => {
			expect(
				decide(
					risks,
					event({
						action: "unlabeled",
						label: "human-approved",
						approvedForHead: true,
					}),
				),
			).toMatchObject({ pass: false, removeLabel: false });
		});

		it("needs the recorded approval for a breaking change", () => {
			const breaking = [findBreakingChange("feat!: drop the v1 API", "", [])];
			expect(breaking).toEqual([
				"the pull request title declares a breaking change",
			]);
			const risky = breaking.filter((risk) => risk !== null);
			expect(decide(risky, event())).toMatchObject({ pass: false });
			expect(decide(risky, ownerAddsLabel)).toMatchObject({ pass: true });
			expect(
				decide(risky, event({ labelPresent: true, approvedForHead: true })),
			).toMatchObject({ pass: true });
		});

		it("keeps the label on a routine change", () => {
			expect(
				decide(routine, event({ action: "synchronize", labelPresent: true })),
			).toMatchObject({ pass: true, removeLabel: false });
		});
	});
});
