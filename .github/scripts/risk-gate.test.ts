import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide, findRisks, parseDiff } from "./risk-gate.ts";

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

		it("passes a routine change, labelled or not", () => {
			const routine = findRisks(fixture("routine.diff"), false);
			expect(decide(routine, false, "opened")).toMatchObject({
				pass: true,
				removeLabel: false,
			});
			expect(decide(routine, true, "synchronize")).toMatchObject({
				pass: true,
				removeLabel: false,
			});
		});

		it("fails a risky change without the label", () => {
			expect(decide(risks, false, "opened")).toMatchObject({
				pass: false,
				removeLabel: false,
			});
		});

		it("passes a risky change once the maintainer labels it", () => {
			expect(decide(risks, true, "labeled")).toMatchObject({
				pass: true,
				removeLabel: false,
			});
		});

		it("removes the label and fails when new commits touch a risky path", () => {
			const decision = decide(risks, true, "synchronize");
			expect(decision).toMatchObject({ pass: false, removeLabel: true });
			expect(decision.messages.at(-1)).toContain("label is removed");
		});
	});
});
