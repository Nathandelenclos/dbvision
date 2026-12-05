import { APICallError, tool } from "ai";
import {
	runTool,
	type ToolContext,
	toLlmView,
	toolCatalog,
} from "../../tools/application/index.ts";

type CatalogSuccess = Extract<
	Awaited<ReturnType<typeof runTool>>,
	{ ok: true }
>;

class CatalogToolError extends Error {
	constructor(code: string, message: string) {
		super(`${code}: ${message}`);
	}
}

export function aiSdkTools(context: ToolContext, connectionId: string) {
	return Object.fromEntries(
		toolCatalog.map(({ name, description, inputSchema }) => [
			name,
			tool<unknown, CatalogSuccess, Record<string, unknown>>({
				description,
				inputSchema,
				async execute(input) {
					const result = await runTool(name, input, context).catch(
						(error: unknown) => {
							logChatError(error);
							throw new CatalogToolError(
								"tool-failed",
								"The tool could not complete.",
							);
						},
					);
					if (!result.ok)
						throw new CatalogToolError(result.error.code, result.error.message);
					return result;
				},
				async toModelOutput({ output }) {
					if (
						(name === "run_query" || name === "sample_rows") &&
						!Array.isArray(output.value) &&
						"rows" in output.value
					) {
						const mode = await context.connections.aiDataMode({
							userId: context.userId,
							origin: context.origin,
							connectionId,
						});
						if (mode === undefined) {
							return { type: "error-text", value: "Connection not found" };
						}
						const result = { ok: true, value: output.value } as const;
						const view =
							name === "run_query"
								? toLlmView("run_query", result, mode)
								: toLlmView("sample_rows", result, mode);
						return { type: "text", value: JSON.stringify(view) };
					}
					return { type: "text", value: JSON.stringify(output) };
				},
			}),
		]),
	);
}

export function chatStreamError(error: unknown) {
	return error instanceof CatalogToolError
		? error.message
		: "The chat request could not complete.";
}

export function logChatError(error: unknown) {
	if (error instanceof CatalogToolError) return;
	console.warn(
		"Chat request failed",
		APICallError.isInstance(error) && typeof error.statusCode === "number"
			? { status: error.statusCode }
			: {
					errorClass:
						error instanceof Error ? error.constructor.name : "Unknown",
				},
	);
}
