import type {
	ResultColumn,
	Value,
} from "../../../server/target-databases/domain/port.ts";
import { cellText } from "../rows/index.ts";

const formulaPrefixes = new Set("=+-@\t\r\n＝＋－＠");

function csvField(text: string): string {
	const value = formulaPrefixes.has(text.charAt(0)) ? `'${text}` : text;
	return value === "" || /[",;\r\n]/.test(value)
		? `"${value.replaceAll('"', '""')}"`
		: value;
}

/**
 * Export the grid's compact JSON, ISO dates and binary byte counts, with full
 * text even when the grid clips it. NULL is blank and empty text is quoted.
 */
export function toCsv(
	columns: readonly Pick<ResultColumn, "name" | "kind">[],
	rows: readonly (readonly Value[])[],
): string {
	const header = columns.map(({ name }) => csvField(name)).join(",");
	const records = rows.map((row) =>
		columns
			.map(({ kind }, index) => {
				const value = row[index];
				return value == null ? "" : csvField(cellText(value, kind));
			})
			.join(","),
	);
	return [header, ...records, ""].join("\r\n");
}
