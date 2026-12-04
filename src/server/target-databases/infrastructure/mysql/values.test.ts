import mysql, { type FieldPacket } from "mysql2";
import { expect, it } from "vitest";
import { resultColumns, toValue } from "./values.ts";

it("recognizes MySQL types including text versus binary blobs", () => {
	const { Types } = mysql;
	expect(
		resultColumns([
			{ name: "id", columnType: Types.LONG },
			{ name: "name", columnType: Types.VAR_STRING },
			{ name: "time", columnType: Types.DATETIME },
			{ name: "price", columnType: Types.NEWDECIMAL },
			{ name: "file", columnType: Types.BLOB, characterSet: 63 },
			{ name: "description", columnType: Types.BLOB, characterSet: 45 },
			{ name: "metadata", columnType: Types.BLOB, extendedFormat: "json" },
			{ name: "unknown", columnType: -1 },
		] as FieldPacket[]),
	).toEqual([
		{ name: "id", type: "int", kind: "number" },
		{ name: "name", type: "varchar", kind: "text" },
		{ name: "time", type: "datetime", kind: "datetime" },
		{ name: "price", type: "decimal", kind: "decimal" },
		{ name: "file", type: "blob", kind: "binary" },
		{ name: "description", type: "blob", kind: "text" },
		{ name: "metadata", type: "json", kind: "json" },
		{ name: "unknown", type: "unknown", kind: "other" },
	]);
});

it("keeps precise numbers and timestamp fractions and encodes bytes", () => {
	expect(toValue("2024-01-02 00:01:02.123456", "datetime")).toBe(
		"2024-01-02T00:01:02.123456",
	);
	expect(toValue("1.234567890123456789", "decimal")).toBe(
		"1.234567890123456789",
	);
	expect(toValue("18446744073709551615", "bigint")).toBe(
		"18446744073709551615",
	);
	expect(toValue(Buffer.from([0x01, 0xff]), "binary")).toBe("Af8=");
	expect(toValue('{"value":[9007199254740993,null,1]}', "json")).toEqual({
		value: ["9007199254740993", null, 1],
	});
	expect(toValue({ x: 3, y: 1 }, "other")).toEqual({ x: 3, y: 1 });
});
