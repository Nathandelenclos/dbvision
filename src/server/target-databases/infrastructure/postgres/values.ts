import pg from "pg";
import type { ColumnKind, ResultSet, Value } from "../../domain/port.ts";

const timestamp = 1114;
const timestamptz = 1184;
const timetz = 1266;
const json = 114;
const jsonb = 3802;
// Read as text: date, time, interval, the date and time arrays (the default parsers turn them
// into Date or interval objects, which lose precision or depend on the server's time zone),
// numeric[] (parsed as floats) and json[]/jsonb[] (parsed without the big integer handling below).
// The session uses DateStyle ISO and IntervalStyle iso_8601 (driver.ts).
// ponytail: these arrays stay PostgreSQL array literals; parse them if a feature needs it.
const keptAsText = new Set([
	1082, 1083, 1186, 1115, 1182, 1185, 1187, 1231, 199, 3807,
]);

/** `2024-01-02 03:04:05+00` becomes `2024-01-02T03:04:05+00:00`. `infinity` stays as is. */
function toIsoDateTime(text: string): string {
	return text
		.replace(/^(\d{4,}-\d\d-\d\d) /, "$1T")
		.replace(/([+-]\d\d)$/, "$1:00");
}

/**
 * JSON.parse that keeps integers beyond 2^53 as their source text instead of rounding them.
 * ponytail: decimals with more digits than a double holds are still rounded.
 */
function parseJson(text: string): unknown {
	return JSON.parse(
		text,
		(_key: string, value: unknown, context?: { source?: string }) =>
			typeof value === "number" &&
			!Number.isSafeInteger(value) &&
			Number.isInteger(value)
				? (context?.source ?? value)
				: value,
	);
}

/** Type parsers for result values: `pg` defaults, except for the types above. */
export const types: pg.CustomTypesConfig = {
	getTypeParser: ((typeId: number, format?: "text" | "binary") => {
		if (typeId === timestamp || typeId === timestamptz || typeId === timetz) {
			return toIsoDateTime;
		}
		if (typeId === json || typeId === jsonb) return parseJson;
		if (keptAsText.has(typeId)) return (text: string) => text;
		return pg.types.getTypeParser(typeId, format);
	}) as pg.CustomTypesConfig["getTypeParser"],
};

/** Converts a value parsed by `pg` into one JSON carries without loss. */
export function toJsonValue(value: unknown): Value {
	if (value === null || value === undefined) return null;
	switch (typeof value) {
		case "string":
		case "boolean":
			return value;
		case "number":
			return Number.isFinite(value) ? value : String(value);
		case "bigint":
			return value.toString();
	}
	if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
	if (Array.isArray(value)) return value.map(toJsonValue);
	if (typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [key, toJsonValue(item)]),
		);
	}
	return String(value);
}

// Type OIDs from pg_type. The engine reports a domain column with its base type.
// money (790) is "other": its text depends on lc_monetary ("$1,234.56"), not a decimal.
const kinds = new Map<number, ColumnKind>([
	[21, "number"], // int2
	[23, "number"], // int4
	[26, "number"], // oid
	[700, "number"], // float4
	[701, "number"], // float8
	[20, "bigint"], // int8
	[1700, "decimal"], // numeric
	[25, "text"], // text
	[1043, "text"], // varchar
	[1042, "text"], // bpchar
	[18, "text"], // char
	[19, "text"], // name
	[16, "boolean"], // bool
	[1082, "date"],
	[timestamp, "datetime"],
	[timestamptz, "datetime"],
	[1083, "time"],
	[timetz, "time"],
	[json, "json"],
	[jsonb, "json"],
	[17, "binary"], // bytea
	[2950, "uuid"],
]);

/** The engine-neutral kind of a PostgreSQL type. */
export function kindOf(typeId: number): ColumnKind {
	return kinds.get(typeId) ?? "other";
}

/** Builds the port's result from rows in array mode, keeping at most `maxRows` rows. */
export function toResultSet(
	fields: { name: string; dataTypeID: number }[],
	rows: unknown[][],
	typeNames: string[],
	maxRows: number,
): ResultSet {
	return {
		columns: fields.map((field, index) => ({
			name: field.name,
			type: typeNames[index] ?? "unknown",
			kind: kindOf(field.dataTypeID),
		})),
		rows: rows.slice(0, maxRows).map((row) => row.map(toJsonValue)),
		truncated: rows.length > maxRows,
	};
}
