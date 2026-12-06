import type {
	ColumnKind,
	Value,
} from "../../../server/target-databases/domain/port.ts";
import { formatDateTime, formatNumber } from "../../lib/format.ts";

export function cellText(
	value: Exclude<Value, null>,
	kind: ColumnKind,
): string {
	if (kind === "binary" && typeof value === "string") {
		const bytes =
			Math.floor((value.length * 3) / 4) -
			(value.endsWith("==") ? 2 : Number(value.endsWith("=")));
		return `Binary, ${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
	}
	return kind === "json" || typeof value === "object"
		? JSON.stringify(value)
		: String(value);
}

export function cellDisplay(
	value: Exclude<Value, null>,
	kind: ColumnKind,
): string {
	if (kind === "number" && typeof value === "number")
		return formatNumber(value);
	if (kind === "datetime" && typeof value === "string") {
		const timestamp = formatDateTime(value);
		if (timestamp !== "Invalid date") return timestamp;
	}
	const text = cellText(value, kind);
	return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

export function cellCopyText(value: Value): string {
	if (value === null) return "NULL";
	return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function cellDetail(value: Value, kind: ColumnKind): string {
	if (value === null) return "NULL";
	if (kind === "binary" && typeof value === "string") {
		if (!value) return "Binary, 0 bytes";
		try {
			const preview = Array.from(atob(value.slice(0, 32)), (byte) =>
				byte.charCodeAt(0).toString(16).padStart(2, "0"),
			).join(" ");
			return value.length > 32 ? `${preview} …` : preview;
		} catch {
			return "Binary preview unavailable";
		}
	}
	if (kind === "json" || typeof value === "object")
		return JSON.stringify(value, null, 2);
	return value === "" ? "Empty string" : String(value);
}
