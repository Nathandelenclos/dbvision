import type Database from "better-sqlite3";
import { DriverError } from "../../domain/errors.ts";
import type { ColumnKind, ResultSet, Value } from "../../domain/port.ts";

type SqliteValue = bigint | number | string | Buffer | null;

function declaredKind(type: string): ColumnKind {
	const name = type
		.toUpperCase()
		.replace(/\(.*\)$/, "")
		.trim();
	if (/^(BIG ?INT|UNSIGNED BIG INT|INT8)$/.test(name)) return "bigint";
	if (name.includes("INT") || /^(REAL|FLOAT|DOUBLE.*)$/.test(name))
		return "number";
	if (/^(DECIMAL|NUMERIC)$/.test(name)) return "decimal";
	if (name.includes("CHAR") || /^(TEXT|CLOB)$/.test(name)) return "text";
	if (/^BOOL(EAN)?$/.test(name)) return "boolean";
	if (name === "DATE") return "date";
	if (/^(TIMESTAMP|DATETIME)\b/.test(name)) return "datetime";
	if (/^TIME\b/.test(name)) return "time";
	if (name === "BLOB") return "binary";
	return "other";
}

function observedKind(value: Exclude<SqliteValue, null>): ColumnKind {
	if (typeof value === "bigint")
		return Number.isSafeInteger(Number(value)) ? "number" : "bigint";
	if (typeof value === "number") return "number";
	if (typeof value === "string") return "text";
	return "binary";
}

function columnKind(
	type: string,
	rows: SqliteValue[][],
	index: number,
): ColumnKind {
	const kind = declaredKind(type);
	// A declared BLOB column can hold text or numbers (SQLite typing is per value), so
	// `binary` (base64) is only reported when every value really is a Buffer.
	if (kind !== "number" && kind !== "other" && kind !== "binary") return kind;
	let inferred: ColumnKind | undefined;
	let integral = true;
	for (const row of rows) {
		const value = row[index];
		if (value == null) continue;
		integral &&= typeof value === "bigint";
		const observed = observedKind(value);
		if (!inferred || observed === inferred) {
			inferred = observed;
		} else if (integral) {
			inferred = "bigint";
		} else {
			return "other";
		}
	}
	return inferred === "bigint" && !integral ? "other" : (inferred ?? kind);
}

function jsonValue(value: SqliteValue, kind: ColumnKind): Value {
	if (typeof value === "bigint") {
		if (kind === "boolean" && (value === 0n || value === 1n))
			return value === 1n;
		const number = Number(value);
		return kind === "decimal" ||
			kind === "bigint" ||
			!Number.isSafeInteger(number)
			? value.toString()
			: number;
	}
	if (typeof value === "number")
		return kind === "decimal" || !Number.isFinite(value)
			? String(value)
			: value;
	if (typeof value === "string" && kind === "datetime")
		return value.replace(/^(\d{4}-\d\d-\d\d) /, "$1T");
	if (Buffer.isBuffer(value)) return value.toString("base64");
	return value;
}

export function execute(
	db: Database.Database,
	sql: string,
	maxRows: number,
	values: (string | number)[] = [],
): ResultSet {
	let statement: Database.Statement<(string | number)[], SqliteValue[]>;
	try {
		statement = db.prepare(sql);
	} catch (error) {
		if (error instanceof RangeError || error instanceof TypeError)
			throw new DriverError("syntax", error.message);
		throw error;
	}
	if (statement.readonly === false)
		throw new DriverError("read-only", "SQLite statements must be read-only.");
	if (!statement.reader) {
		statement.run(...values);
		return { rows: [], columns: [], truncated: false };
	}

	const rows: SqliteValue[][] = [];
	let truncated = false;
	for (const row of statement
		.safeIntegers()
		.raw()
		.iterate(...values)) {
		if (rows.length === maxRows) {
			truncated = true;
			break;
		}
		rows.push(row);
	}
	const columns = statement.columns().map(({ name, type }, index) => ({
		name,
		type: type ?? "",
		kind: columnKind(type ?? "", rows, index),
	}));
	return {
		columns,
		rows: rows.map((row) =>
			row.map((value, index) =>
				jsonValue(value, columns[index]?.kind ?? "other"),
			),
		),
		truncated,
	};
}
