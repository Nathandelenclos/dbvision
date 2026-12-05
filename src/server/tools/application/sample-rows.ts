import { z } from "zod";
import { dataResult, maxToolRows } from "./data-result.ts";
import { defineTool } from "./define-tool.ts";

export const sampleRows = defineTool({
	name: "sample_rows",
	description:
		"Read the first rows of a table or view on a saved connection (20 by default).",
	inputSchema: z.strictObject({
		connectionId: z.string().min(1),
		schema: z.string().min(1),
		table: z.string().min(1),
		limit: z.number().int().min(1).max(maxToolRows).default(20),
	}),
	async execute(input, { connections, ...actor }) {
		return dataResult(
			await connections.sampleRows({ ...actor, ...input }),
			input.limit,
		);
	},
});
