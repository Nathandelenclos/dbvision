import type { AiDataMode } from "../../connections/application/index.ts";
import type { ResultSet } from "../../target-databases/domain/port.ts";
import type { ToolResult } from "../domain/tool.ts";
import { toolFailure } from "./define-tool.ts";

export const maxSampleRows = 20;

export const rowsForbidden = toolFailure(
	"data-mode-forbids-rows",
	"This connection allows AI to see schema only. Sampling rows is disabled.",
);

type QueryMetadata = Pick<ResultSet, "columns" | "truncated"> & {
	rowCount: number;
};
type SchemaTool = "list_connections" | "list_tables" | "describe_table";

export function toLlmView<Value, Code extends string>(
	name: SchemaTool,
	result: ToolResult<Value, Code>,
	mode: AiDataMode,
): ToolResult<Value, Code>;
export function toLlmView<Code extends string>(
	name: "sample_rows",
	result: ToolResult<ResultSet, Code>,
	mode: AiDataMode,
): ToolResult<ResultSet, Code | "data-mode-forbids-rows">;
export function toLlmView<Code extends string>(
	name: "run_query",
	result: ToolResult<ResultSet | QueryMetadata, Code>,
	mode: AiDataMode,
): ToolResult<ResultSet | QueryMetadata, Code>;
export function toLlmView(
	...[name, result, mode]:
		| [SchemaTool, ToolResult<unknown, string>, AiDataMode]
		| ["sample_rows", ToolResult<ResultSet, string>, AiDataMode]
		| ["run_query", ToolResult<ResultSet | QueryMetadata, string>, AiDataMode]
): ToolResult<unknown, string> {
	if (name !== "sample_rows" && name !== "run_query") return result;
	if (!result.ok) return result;
	if (name === "sample_rows" && mode === "schema") return rowsForbidden;

	const { value } = result;
	if (!("rows" in value)) return result;
	const { columns, rows, truncated } = value;
	if (mode === "schema")
		return { ok: true, value: { columns, rowCount: rows.length, truncated } };
	if (
		(name === "run_query" && mode === "results") ||
		rows.length <= maxSampleRows
	)
		return result;
	return {
		ok: true,
		value: { columns, rows: rows.slice(0, maxSampleRows), truncated: true },
	};
}
