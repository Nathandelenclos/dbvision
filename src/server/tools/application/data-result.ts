import type { ResultSet } from "../../target-databases/domain/port.ts";
import type { ToolResult } from "../domain/tool.ts";
import { toolFailure } from "./define-tool.ts";

export const maxToolRows = 100;
const maxRowBytes = 64 * 1024;

export function dataResult(
	result: ResultSet | undefined,
	maxRows: number,
): ToolResult<ResultSet, "connection-not-found"> {
	if (!result)
		return toolFailure("connection-not-found", "Connection not found");

	const rows: ResultSet["rows"] = [];
	let bytes = 2; // The surrounding JSON array brackets.
	for (const row of result.rows) {
		if (rows.length === maxRows) break;
		bytes += Buffer.byteLength(JSON.stringify(row)) + (rows.length ? 1 : 0);
		if (bytes > maxRowBytes) break;
		rows.push(row);
	}
	return {
		ok: true,
		value: {
			columns: result.columns,
			rows,
			truncated: result.truncated || rows.length < result.rows.length,
		},
	};
}
