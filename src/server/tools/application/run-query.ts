import { z } from "zod";
import { dataResult, maxToolRows } from "./data-result.ts";
import { defineTool } from "./define-tool.ts";

export const runQuery = defineTool({
	name: "run_query",
	description:
		"Run one read-only SQL statement on a saved connection and return up to 100 rows.",
	inputSchema: z.strictObject({
		connectionId: z.string().min(1),
		sql: z
			.string()
			.refine((sql) => sql.trim().length > 0 && !sql.includes("\0")),
		maxRows: z.number().int().min(1).max(maxToolRows).default(maxToolRows),
	}),
	async execute(input, { connections, ...actor }) {
		return dataResult(
			await connections.runQuery({ ...actor, ...input }),
			input.maxRows,
		);
	},
});
