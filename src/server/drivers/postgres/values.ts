import pg from "pg";
import type { ResultSet, Value } from "../port.ts";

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

/** Builds the port's result from rows in array mode, keeping at most `maxRows` rows. */
export function toResultSet(
	fields: { name: string }[],
	rows: unknown[][],
	typeNames: string[],
	maxRows: number,
): ResultSet {
	return {
		columns: fields.map((field, index) => ({
			name: field.name,
			type: typeNames[index] ?? "unknown",
		})),
		rows: rows.slice(0, maxRows).map((row) => row.map(toJsonValue)),
		truncated: rows.length > maxRows,
	};
}
