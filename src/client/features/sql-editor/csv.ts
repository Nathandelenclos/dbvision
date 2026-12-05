import type {
	ResultColumn,
	Value,
} from "../../../server/target-databases/domain/port.ts";
import { cellText } from "../rows/index.ts";

const formulaPrefixes = new Set("=+-@\t\r\n＝＋－＠");
const negativeNumber = /^-(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function csvField(text: string, neutralizeFormula = true): string {
	const value =
		neutralizeFormula && formulaPrefixes.has(text.charAt(0))
			? `'${text}`
			: text;
	return value === "" || /[",;\r\n]/.test(value)
		? `"${value.replaceAll('"', '""')}"`
		: value;
}

function binaryText(value: string): string {
	try {
		const bytes = atob(value);
		if (btoa(bytes) === value) {
			const hex = Array.from(bytes, (byte) =>
				byte.charCodeAt(0).toString(16).padStart(2, "0"),
			).join("");
			return `\\x${hex}`;
		}
	} catch {
		// SQLite can store text in a BLOB column.
	}
	return value;
}

export function toCsv(
	columns: readonly Pick<ResultColumn, "name" | "kind">[],
	rows: readonly (readonly Value[])[],
): string {
	const header = columns.map(({ name }) => csvField(name)).join(",");
	const records = rows.map((row) =>
		columns
			.map(({ kind }, index) => {
				const value = row[index];
				if (value == null) return "";
				const text =
					kind === "binary" && typeof value === "string"
						? binaryText(value)
						: cellText(value, kind);
				return csvField(
					text,
					typeof value !== "number" && !negativeNumber.test(text),
				);
			})
			.join(","),
	);
	return [header, ...records, ""].join("\r\n");
}
