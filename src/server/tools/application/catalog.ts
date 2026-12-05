import type { ToolContext } from "./context.ts";
import { toolFailure } from "./define-tool.ts";
import { describeTable } from "./describe-table.ts";
import { listConnections } from "./list-connections.ts";
import { listTables } from "./list-tables.ts";
import { runQuery } from "./run-query.ts";
import { sampleRows } from "./sample-rows.ts";

export const toolCatalog = [
	listConnections,
	listTables,
	describeTable,
	sampleRows,
	runQuery,
] as const;

export async function runTool(
	name: string,
	input: unknown,
	context: ToolContext,
) {
	const tool = toolCatalog.find((tool) => tool.name === name);
	return tool
		? tool.execute(input, context)
		: toolFailure("invalid-input", "Unknown tool");
}
