import { describe, expect, it } from "vitest";
import { splitBatches } from "./databases.ts";

describe("splitBatches", () => {
	it("splits a sqlcmd script on its GO lines and drops empty batches", () => {
		const script =
			"CREATE DATABASE shop;\nGO\n\nUSE shop;\n  go  \nSELECT 1;\nGO\n";

		expect(splitBatches(script)).toEqual([
			"CREATE DATABASE shop;",
			"USE shop;",
			"SELECT 1;",
		]);
	});

	it("keeps GO inside a line as SQL", () => {
		expect(splitBatches("SELECT 'GO' AS word;")).toEqual([
			"SELECT 'GO' AS word;",
		]);
	});
});
