import { z } from "zod";
import { defineTool, toolFailure } from "./define-tool.ts";

export const describeTable = defineTool({
	name: "describe_table",
	description:
		"Describe a table or view's columns, primary key, indexes and foreign keys.",
	inputSchema: z.strictObject({
		connectionId: z.string().min(1),
		schema: z.string().min(1),
		table: z.string().min(1),
	}),
	async execute(input, { connections, ...actor }) {
		const detail = await connections.describeTable({ ...actor, ...input });
		if (detail === undefined)
			return toolFailure("connection-not-found", "Connection not found");
		if (detail === null)
			return toolFailure("table-not-found", "Table not found");
		return { ok: true, value: detail };
	},
});
