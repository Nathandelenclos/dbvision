import { z } from "zod";
import { dataResult, maxToolRows } from "./data-result.ts";
import { defineTool, toolFailure } from "./define-tool.ts";
import { maxSampleRows, rowsForbidden, toLlmView } from "./llm-view.ts";

export const sampleRows = defineTool({
	name: "sample_rows",
	description:
		"Read the first rows of a table or view. AI receives at most 20 rows; schema-only connections disable sampling.",
	inputSchema: z.strictObject({
		connectionId: z.string().min(1),
		schema: z.string().min(1),
		table: z.string().min(1),
		limit: z.number().int().min(1).max(maxToolRows).default(maxSampleRows),
	}),
	async execute(input, { connections, ...actor }) {
		const scope = { ...actor, connectionId: input.connectionId };
		const mode = await connections.aiDataMode(scope);
		if (mode === undefined)
			return toolFailure("connection-not-found", "Connection not found");
		if (mode === "schema") return rowsForbidden;
		const result = dataResult(
			await connections.sampleRows({ ...actor, ...input }),
			input.limit,
		);
		if (actor.origin === "assistant" || !result.ok) return result;
		// Recheck after the read in case the owner changed the policy while it ran.
		const current = await connections.aiDataMode(scope);
		return current === undefined
			? toolFailure("connection-not-found", "Connection not found")
			: toLlmView("sample_rows", result, current);
	},
});
