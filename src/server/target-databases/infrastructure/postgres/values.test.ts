import { describe, expect, it } from "vitest";
import { kindOf, toJsonValue, toResultSet, types } from "./values.ts";

// Type OIDs from pg_type.
const oid = {
	int4: 23,
	int8: 20,
	numeric: 1700,
	bytea: 17,
	date: 1082,
	timestamp: 1114,
	timestamptz: 1184,
	interval: 1186,
	time: 1083,
	timestampArray: 1115,
	timetz: 1266,
	numericArray: 1231,
	jsonb: 3802,
};

const parse = (typeId: number, text: string) =>
	toJsonValue(types.getTypeParser(typeId, "text")(text));

describe("types", () => {
	it("parses integers that fit a double as numbers", () => {
		expect(parse(oid.int4, "42")).toBe(42);
	});

	it("keeps bigint and numeric as strings", () => {
		expect(parse(oid.int8, "9007199254740993")).toBe("9007199254740993");
		expect(parse(oid.numeric, "10.20")).toBe("10.20");
	});

	it("turns binary data into base64", () => {
		expect(parse(oid.bytea, "\\x0102ff")).toBe("AQL/");
	});

	it("writes timestamps in ISO 8601, with the offset when there is one", () => {
		expect(parse(oid.timestamp, "2024-01-02 03:04:05.123456")).toBe(
			"2024-01-02T03:04:05.123456",
		);
		expect(parse(oid.timestamptz, "2024-01-02 03:04:05+00")).toBe(
			"2024-01-02T03:04:05+00:00",
		);
		expect(parse(oid.timestamptz, "2024-01-02 03:04:05+05:30")).toBe(
			"2024-01-02T03:04:05+05:30",
		);
	});

	it("keeps exact decimals in arrays and big integers in JSON", () => {
		expect(parse(oid.numericArray, "{1.10,2.20}")).toBe("{1.10,2.20}");
		expect(parse(oid.jsonb, '{"id": 9007199254740993, "n": 1.5}')).toEqual({
			id: "9007199254740993",
			n: 1.5,
		});
	});

	it("writes time zone offsets as hours and minutes", () => {
		expect(parse(oid.timetz, "03:04:05+02")).toBe("03:04:05+02:00");
	});

	it("keeps dates, times, intervals and special values as the engine wrote them", () => {
		expect(parse(oid.date, "2024-01-02")).toBe("2024-01-02");
		expect(parse(oid.time, "03:04:05")).toBe("03:04:05");
		expect(parse(oid.interval, "P1Y2M3DT4H")).toBe("P1Y2M3DT4H");
		expect(parse(oid.timestamp, "infinity")).toBe("infinity");
		expect(parse(oid.timestampArray, '{"2024-01-02 03:04:05"}')).toBe(
			'{"2024-01-02 03:04:05"}',
		);
	});
});

describe("toJsonValue", () => {
	it.each([
		[null, null],
		[undefined, null],
		[true, true],
		["text", "text"],
		[1.5, 1.5],
		[Number.NaN, "NaN"],
		[Number.POSITIVE_INFINITY, "Infinity"],
		[12345678901234567890n, "12345678901234567890"],
	])("converts %s to %j", (value, expected) => {
		expect(toJsonValue(value)).toEqual(expected);
	});

	it("converts arrays and JSON documents value by value", () => {
		expect(
			toJsonValue({ ids: [1, 2n], nested: { blob: Buffer.from([1]) } }),
		).toEqual({ ids: [1, "2"], nested: { blob: "AQ==" } });
	});
});

describe("kindOf", () => {
	it.each([
		[21, "number"],
		[oid.int4, "number"],
		[26, "number"],
		[700, "number"],
		[701, "number"],
		[oid.int8, "bigint"],
		[oid.numeric, "decimal"],
		[25, "text"],
		[1043, "text"],
		[1042, "text"],
		[18, "text"],
		[19, "text"],
		[16, "boolean"],
		[oid.date, "date"],
		[oid.timestamp, "datetime"],
		[oid.timestamptz, "datetime"],
		[oid.time, "time"],
		[oid.timetz, "time"],
		[114, "json"],
		[oid.jsonb, "json"],
		[oid.bytea, "binary"],
		[2950, "uuid"],
		[oid.interval, "other"],
		[790, "other"],
		[oid.numericArray, "other"],
	])("maps type %i to %s", (typeId, kind) => {
		expect(kindOf(typeId)).toBe(kind);
	});
});

describe("toResultSet", () => {
	const fields = [
		{ name: "id", dataTypeID: oid.int4 },
		{ name: "name", dataTypeID: 25 },
	];

	it("caps the rows and says so", () => {
		const result = toResultSet(
			fields,
			[
				[1, "a"],
				[2, "b"],
				[3, "c"],
			],
			["integer", "text"],
			2,
		);

		expect(result).toEqual({
			columns: [
				{ name: "id", type: "integer", kind: "number" },
				{ name: "name", type: "text", kind: "text" },
			],
			rows: [
				[1, "a"],
				[2, "b"],
			],
			truncated: true,
		});
	});

	it("is not truncated when the rows fit", () => {
		expect(toResultSet(fields, [[1, "a"]], ["integer", "text"], 1)).toEqual(
			expect.objectContaining({ truncated: false, rows: [[1, "a"]] }),
		);
	});
});
