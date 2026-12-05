import type { ToolContext } from "../domain/tool.ts";
import { toolFailure } from "./define-tool.ts";
import { describeTable } from "./describe-table.ts";
import { listConnections } from "./list-connections.ts";
import { listTables } from "./list-tables.ts";

export const toolCatalog = [
	listConnections,
	listTables,
	describeTable,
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
