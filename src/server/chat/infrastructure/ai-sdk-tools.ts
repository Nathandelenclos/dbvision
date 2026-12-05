import { APICallError, InvalidToolInputError, tool } from "ai";
import { z } from "zod";
import { chartSpecSchema } from "../../../shared/charts/spec.ts";
import { sqlStatementSchema } from "../../query/application/index.ts";
import {
	DriverError,
	driverErrorMessages,
} from "../../target-databases/domain/port.ts";
import {
	runTool,
	type ToolContext,
	toLlmView,
	toolCatalog,
} from "../../tools/application/index.ts";
import { renderChart } from "../application/queries/render-chart.ts";

type CatalogSuccess = Extract<
	Awaited<ReturnType<typeof runTool>>,
	{ ok: true }
>;

class CatalogToolError extends Error {
	constructor(code: string, message: string) {
		super(`${code}: ${message}`);
	}
}

const chartInput = z
	.strictObject({ spec: chartSpecSchema })
	.refine(({ spec }) => sqlStatementSchema.safeParse(spec.sql).success, {
		path: ["spec", "sql"],
		message: "Invalid source SQL",
	});
const invalidChartInput = "Provide a valid chart specification and source SQL.";

function renderChartTool(context: ToolContext, connectionId: string) {
	return tool({
		description:
			"Render a chart in the chat from a read-only SQL query. Map the chart fields to the query's result columns. At most 50,000 rows are plotted, so aggregate in SQL if more rows are needed.",
		inputSchema: chartInput,
		async execute(input) {
			const parsed = chartInput.safeParse(input);
			if (!parsed.success)
				throw new CatalogToolError("invalid-input", invalidChartInput);
			const result = await renderChart(
				context,
				connectionId,
				parsed.data.spec,
			).catch((error: unknown) => {
				if (error instanceof DriverError)
					throw new CatalogToolError(
						error.code,
						driverErrorMessages[error.code],
					);
				logChatError(error);
				throw new CatalogToolError(
					"tool-failed",
					"The tool could not complete.",
				);
			});
			if (result.error)
				throw new CatalogToolError(result.error.code, result.error.message);
			return { ok: true, value: result.value } as const;
		},
		toModelOutput({ output }) {
			// Stored tool parts replay only a count. Live row values are for the user in every data mode.
			const value: {
				rows?: readonly unknown[];
				rowCount?: number;
				truncated?: boolean;
			} = output.value;
			const count = value.rows?.length ?? value.rowCount;
			const summary =
				count === undefined
					? "Chart rendered."
					: `Chart rendered from ${value.truncated ? "the first " : ""}${count} ${count === 1 ? "row" : "rows"}.`;
			return { type: "text", value: summary };
		},
	});
}

export function aiSdkTools(context: ToolContext, connectionId: string) {
	const catalog = Object.fromEntries(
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
	return Object.assign(catalog, {
		render_chart: renderChartTool(context, connectionId),
	});
}

export function chatStreamError(error: unknown) {
	if (
		InvalidToolInputError.isInstance(error) &&
		error.toolName === "render_chart"
	)
		return `invalid-input: ${invalidChartInput}`;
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
