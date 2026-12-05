import sql from "mssql";
import { expect, it } from "vitest";
import { resultSet } from "./values.ts";

it("preserves JSON-safe types and strips only the trailing cursor status", () => {
	const columns = [
		{ name: "rowstat", type: sql.BigInt },
		{ name: "price", type: sql.Decimal, scale: 2 },
		{ name: "binary", type: sql.VarBinary },
		{ name: "day", type: sql.Date },
		{ name: "time", type: sql.Time },
		{ name: "stamp", type: sql.DateTime2 },
		{ name: "rowstat", type: sql.Int },
	];
	const stamp = new Date("2024-01-02T03:04:05.001Z");
	Object.defineProperty(stamp, "nanosecondsDelta", { value: 0.0002345 });
	const values = [
		"9007199254740993",
		1.37,
		Buffer.from("data"),
		stamp,
		stamp,
		stamp,
		1,
	];
	const rows = Object.assign([values, values], {
		columns,
	}) as unknown as sql.IRecordSet<unknown[]>;
	expect(resultSet(rows, 1, true)).toEqual({
		columns: [
			{ name: "rowstat", type: "bigint", kind: "bigint" },
			{ name: "price", type: "decimal", kind: "decimal" },
			{ name: "binary", type: "varbinary", kind: "binary" },
			{ name: "day", type: "date", kind: "date" },
			{ name: "time", type: "time", kind: "time" },
			{ name: "stamp", type: "datetime2", kind: "datetime" },
		],
		rows: [
			[
				"9007199254740993",
				"1.37",
				"ZGF0YQ==",
				"2024-01-02",
				"03:04:05.0012345",
				"2024-01-02T03:04:05.0012345Z",
			],
		],
		truncated: true,
	});
});

it("reports decimals the wire driver cannot represent exactly", () => {
	const rows = Object.assign([[123456789012345.67]], {
		columns: [{ name: "d", type: sql.Decimal, scale: 2 }],
	}) as unknown as sql.IRecordSet<unknown[]>;
	expect(() => resultSet(rows, 1)).toThrow("Cast it to varchar");
});
