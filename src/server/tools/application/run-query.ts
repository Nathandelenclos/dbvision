import { z } from "zod";
import { sqlStatementSchema } from "../../query/application/index.ts";
import { dataResult, maxToolRows } from "./data-result.ts";
import { defineTool, toolFailure } from "./define-tool.ts";
import { toLlmView } from "./llm-view.ts";

export const runQuery = defineTool({
	name: "run_query",
	description:
		"Run one read-only SQL statement, up to 100 rows. Schema mode shares only columns and row count with AI; samples mode shares at most 20 rows.",
	inputSchema: z.strictObject({
		connectionId: z.string().min(1),
		sql: sqlStatementSchema,
		maxRows: z.number().int().min(1).max(maxToolRows).default(maxToolRows),
	}),
	async execute(input, { connections, ...actor }) {
		const result = dataResult(
			await connections.runQuery({ ...actor, ...input }),
			input.maxRows,
		);
		if (actor.origin !== "mcp" || !result.ok) return result;
		const mode = await connections.aiDataMode({
			...actor,
			connectionId: input.connectionId,
		});
		return mode === undefined
			? toolFailure("connection-not-found", "Connection not found")
			: toLlmView("run_query", result, mode);
	},
});
