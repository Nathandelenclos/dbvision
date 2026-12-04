import mysql, { type FieldPacket } from "mysql2";
import type { ColumnKind, Value } from "../../domain/port.ts";

const { Types } = mysql;
const kinds = new Map<number, ColumnKind>([
	[Types.TINY, "number"],
	[Types.SHORT, "number"],
	[Types.LONG, "number"],
	[Types.INT24, "number"],
	[Types.FLOAT, "number"],
	[Types.DOUBLE, "number"],
	[Types.YEAR, "number"],
	[Types.LONGLONG, "bigint"],
	[Types.DECIMAL, "decimal"],
	[Types.NEWDECIMAL, "decimal"],
	[Types.VARCHAR, "text"],
	[Types.VAR_STRING, "text"],
	[Types.STRING, "text"],
	[Types.DATE, "date"],
	[Types.NEWDATE, "date"],
	[Types.TIME, "time"],
	[Types.DATETIME, "datetime"],
	[Types.TIMESTAMP, "datetime"],
	[Types.JSON, "json"],
	[Types.BIT, "binary"],
]);

const blobs = new Set([
	Types.TINY_BLOB,
	Types.MEDIUM_BLOB,
	Types.LONG_BLOB,
	Types.BLOB,
]);
const stringTypes = new Set([Types.VARCHAR, Types.VAR_STRING, Types.STRING]);
const sqlTypeNames = new Map([
	[Types.TINY, "tinyint"],
	[Types.SHORT, "smallint"],
	[Types.LONG, "int"],
	[Types.INT24, "mediumint"],
	[Types.LONGLONG, "bigint"],
	[Types.NEWDECIMAL, "decimal"],
	[Types.VAR_STRING, "varchar"],
	[Types.STRING, "char"],
]);

export function resultColumns(fields: FieldPacket[]) {
	return fields.map((field) => {
		const wireType = field.columnType ?? field.type ?? -1;
		const isBinary = (field.characterSet ?? field.charsetNr) === 63;
		let kind: ColumnKind = kinds.get(wireType) ?? "other";
		let type =
			field.extendedTypeName ??
			sqlTypeNames.get(wireType) ??
			Types[wireType as keyof typeof Types]?.toString().toLowerCase() ??
			"unknown";
		if ((blobs.has(wireType) || stringTypes.has(wireType)) && isBinary)
			kind = "binary";
		else if (blobs.has(wireType)) kind = "text";
		if (field.extendedFormat === "json") {
			kind = "json";
			type = "json";
		}
		return { name: field.name, type, kind };
	});
}

export function toValue(value: unknown, kind: ColumnKind): Value {
	if (value === null || value === undefined) return null;
	if (Buffer.isBuffer(value)) return value.toString("base64");
	if (typeof value === "number")
		return Number.isFinite(value) ? value : String(value);
	if (typeof value === "boolean") return value;
	if (typeof value === "bigint") return value.toString();
	if (typeof value === "string") {
		if (kind === "datetime") return value.replace(" ", "T");
		if (kind === "json") {
			return JSON.parse(
				value,
				(_key: string, entry: unknown, context?: { source?: string }) =>
					typeof entry === "number" &&
					Number.isInteger(entry) &&
					!Number.isSafeInteger(entry)
						? (context?.source ?? entry)
						: entry,
			) as Value;
		}
	}
	// mysql2 materializes spatial values as arrays and nested coordinate objects.
	if (Array.isArray(value))
		return value.map((entry) => toValue(entry, "other"));
	if (typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, entry]) => [
				key,
				toValue(entry, "other"),
			]),
		);
	}
	return String(value);
}
