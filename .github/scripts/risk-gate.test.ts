import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide, type Event, findRisks, parseDiff } from "./risk-gate.ts";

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

	it("fails closed on an empty or unreadable diff", () => {
		expect(findRisks(parseDiff(""), false)).toEqual([
			"no file found in the diff: the gate cannot check it",
		]);
	});

	describe("decision", () => {
		const risks = findRisks(fixture("sensitive-paths.diff"), false);
		const routine = findRisks(fixture("routine.diff"), false);
		const event = (overrides: Partial<Event> = {}): Event => ({
			action: "opened",
			label: "",
			labelPresent: false,
			approvedForHead: false,
			baseChanged: false,
			...overrides,
		});

		it("passes a routine change without approval", () => {
			expect(decide(routine, event())).toMatchObject({
				pass: true,
				removeLabel: false,
				approval: null,
			});
		});

		it("fails a risky change without the label", () => {
			expect(decide(risks, event())).toMatchObject({
				pass: false,
				removeLabel: false,
			});
		});

		it("approves the reviewed commit when the maintainer adds the label", () => {
			expect(
				decide(
					risks,
					event({
						action: "labeled",
						label: "human-approved",
						labelPresent: true,
					}),
				),
			).toMatchObject({ pass: true, removeLabel: false, approval: "success" });
		});

		it("keeps the approval for later events on the same commit", () => {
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
			).toMatchObject({ pass: true, removeLabel: false, approval: null });
		});

		it("removes the label and fails when new commits touch a risky path", () => {
			const decision = decide(
				risks,
				event({ action: "synchronize", labelPresent: true }),
			);
			expect(decision).toMatchObject({
				pass: false,
				removeLabel: true,
				approval: null,
			});
			expect(decision.messages.at(-1)).toContain("it is removed");
		});

		it("fails closed when a label is present but no approval was recorded for the head", () => {
			expect(
				decide(
					risks,
					event({
						action: "labeled",
						label: "documentation",
						labelPresent: true,
					}),
				),
			).toMatchObject({ pass: false, removeLabel: true });
		});

		it("revokes the approval when the base branch changes", () => {
			expect(
				decide(
					risks,
					event({
						action: "edited",
						labelPresent: true,
						approvedForHead: true,
						baseChanged: true,
					}),
				),
			).toMatchObject({ pass: false, removeLabel: true, approval: "failure" });
		});

		it("revokes the approval when the maintainer removes the label", () => {
			expect(
				decide(
					risks,
					event({
						action: "unlabeled",
						label: "human-approved",
						approvedForHead: true,
					}),
				),
			).toMatchObject({ pass: false, removeLabel: false, approval: "failure" });
		});

		it("keeps the label on a routine change", () => {
			expect(
				decide(routine, event({ action: "synchronize", labelPresent: true })),
			).toMatchObject({ pass: true, removeLabel: false });
		});
	});
});
