import { z } from "zod";
import { defineTool, toolFailure } from "./define-tool.ts";

export const listTables = defineTool({
	name: "list_tables",
	description:
		"List tables and views in a saved connection, optionally filtered by schema.",
	inputSchema: z.strictObject({
		connectionId: z.string().min(1),
		schema: z.string().min(1).optional(),
	}),
	async execute({ connectionId, schema }, { connections, ...actor }) {
		const tables = await connections.listTables({ ...actor, connectionId });
		if (!tables)
			return toolFailure("connection-not-found", "Connection not found");
		return {
			ok: true,
			value:
				schema === undefined
					? tables
					: tables.filter((table) => table.schema === schema),
		};
	},
});
