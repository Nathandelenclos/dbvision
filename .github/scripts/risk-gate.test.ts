import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findRisks, parseDiff } from "./risk-gate.ts";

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
});
