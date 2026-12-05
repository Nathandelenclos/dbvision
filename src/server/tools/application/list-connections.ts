import { z } from "zod";
import { defineTool } from "./define-tool.ts";

export const listConnections = defineTool({
	name: "list_connections",
	description: "List the saved database connections available to the caller.",
	inputSchema: z.strictObject({}),
	async execute(_input, { connections, ...actor }) {
		const available = await connections.list(actor);
		return {
			ok: true,
			value: available.map(({ id, name, engine }) => ({ id, name, engine })),
		};
	},
});
