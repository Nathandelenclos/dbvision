import { describe, expect, it } from "vitest";
import { DriverError, lineAndColumn } from "./errors.ts";

describe("DriverError", () => {
	it("keeps the query position alongside the original cause", () => {
		const cause = new Error("unexpected token");
		const position = { line: 2 };
		const error = new DriverError("syntax", cause.message, { cause, position });

		expect(error.position).toEqual({ line: 2 });
		expect(error.cause).toBe(cause);
	});

	it("leaves the query position undefined when the engine provides none", () => {
		expect(
			new DriverError("connection", "connection refused").position,
		).toBeUndefined();
	});
});

describe("lineAndColumn", () => {
	it.each([
		["SELECT", 0, { line: 1, column: 1 }],
		["SELECT\nFROM", 8, { line: 2, column: 2 }],
		["SELECT\r\nFROM", 8, { line: 2, column: 1 }],
		["SELECT\rFROM", 7, { line: 2, column: 1 }],
		["SELECT\n", 7, { line: 2, column: 1 }],
		["'😀'", 3, { line: 1, column: 4 }],
		["'😀'", 1, { line: 1, column: 2 }],
		["SELECT", 100, { line: 1, column: 7 }],
		["SELECT\nFROM", 100, { line: 2, column: 5 }],
		["SELECT", -1, { line: 1, column: 1 }],
		["", 0, { line: 1, column: 1 }],
	] as const)(
		"locates the position in %j at offset %i",
		(sql, offset, position) => {
			expect(lineAndColumn(sql, offset)).toEqual(position);
		},
	);
});
