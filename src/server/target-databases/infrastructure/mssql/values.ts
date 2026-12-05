import sql from "mssql";
import { DriverError } from "../../domain/errors.ts";
import type { ColumnKind, ResultSet, Value } from "../../domain/port.ts";

type Metadata = sql.IColumnMetadata[string];

const typeNames = new Map<Metadata["type"], string>(
	Object.entries(sql.TYPES).map(([name, type]) => [type, name.toLowerCase()]),
);
const kinds: ReadonlyMap<string, ColumnKind> = new Map([
	["tinyint", "number"],
	["smallint", "number"],
	["int", "number"],
	["float", "number"],
	["real", "number"],
	["bigint", "bigint"],
	["decimal", "decimal"],
	["numeric", "decimal"],
	["money", "decimal"],
	["smallmoney", "decimal"],
	["bit", "boolean"],
	["date", "date"],
	["datetime", "datetime"],
	["datetime2", "datetime"],
	["smalldatetime", "datetime"],
	["datetimeoffset", "datetime"],
	["time", "time"],
	["uniqueidentifier", "uuid"],
	["binary", "binary"],
	["varbinary", "binary"],
	["image", "binary"],
	["timestamp", "binary"],
	["char", "text"],
	["nchar", "text"],
	["varchar", "text"],
	["nvarchar", "text"],
	["text", "text"],
	["ntext", "text"],
	["xml", "text"],
	["json", "json"],
]);

function toValue(value: unknown, kind: ColumnKind, scale?: number): Value {
	if (value == null) return null;
	if (Buffer.isBuffer(value)) return value.toString("base64");
	if (value instanceof Date) {
		const iso = value.toISOString();
		if (kind === "date") return iso.slice(0, 10);
		const fraction = (value as Date & { nanosecondsDelta?: number })
			.nanosecondsDelta;
		const exact = fraction
			? `${iso.slice(0, -1)}${String(Math.round(fraction * 1e7)).padStart(4, "0")}Z`
			: iso;
		return kind === "time" ? exact.slice(11, -1) : exact;
	}
	if (kind === "decimal" && typeof value === "number") {
		const places = scale ?? 4;
		// Tedious decodes decimals as binary64. Bound the significand so rounding to
		// the column's scale is unambiguous.
		if (places > 22 || Math.abs(value) * 10 ** places > 2 ** 51) {
			throw new DriverError(
				"other",
				"SQL Server returned a decimal outside the driver's exact range. Cast it to varchar to retrieve it without rounding.",
			);
		}
		return value.toFixed(places);
	}
	if (typeof value === "bigint" || kind === "bigint") return String(value);
	if (
		typeof value === "number" ||
		typeof value === "boolean" ||
		typeof value === "string"
	)
		return value;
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

export function resultSet(
	rows: sql.IRecordSet<unknown[]> | undefined,
	limit: number,
	cursor = false,
): ResultSet {
	if (!rows) return { columns: [], rows: [], truncated: false };
	// Array-row mode preserves duplicate names, including a user column named rowstat.
	const metadata = rows.columns as unknown as Metadata[];
	const wireColumns = cursor ? metadata.slice(0, -1) : metadata;
	const columns = wireColumns.map(({ name, type }) => {
		const engineType =
			typeof type === "function" ? typeNames.get(type) : undefined;
		return {
			name,
			type: engineType ?? "unknown",
			kind: kinds.get(engineType ?? "") ?? "other",
		};
	});
	return {
		columns,
		rows: rows
			.slice(0, limit)
			.map((row) =>
				columns.map(({ kind }, index) =>
					toValue(row[index], kind, wireColumns[index]?.scale),
				),
			),
		truncated: rows.length > limit,
	};
}
