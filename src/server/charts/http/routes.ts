import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import { driverErrorResponse } from "../../http/driver-errors.ts";
import {
	queryLimits,
	sqlStatementSchema,
} from "../../query/application/index.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import {
	type ChartSuggestionDeps,
	suggestCharts,
} from "../application/use-cases/suggest-charts.ts";

const identifier = z
	.string()
	.min(1)
	.refine((value) => !value.includes("\0"));
const requestSchema = z.strictObject({
	source: z.discriminatedUnion("type", [
		z.strictObject({
			type: z.literal("table"),
			schema: identifier,
			name: identifier,
		}),
		z.strictObject({
			type: z.literal("query"),
			sql: sqlStatementSchema,
			maxRows: z.int(),
			timeoutMs: z.int(),
		}),
	]),
});

export function chartRoutes(deps: ChartSuggestionDeps) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof DriverError) return driverErrorResponse(c, error);
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "Malformed JSON in request body" }, 400);
			console.error("Chart suggestion request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.post(
			"/:id/charts/suggest",
			bodyLimit({
				maxSize: queryLimits.bodyBytes,
				onError: (c) => c.json({ error: "Request body too large" }, 413),
			}),
			validator("json", (value, c) => {
				const parsed = requestSchema.safeParse(value);
				return parsed.success
					? parsed.data
					: c.json({ error: "Invalid chart request" }, 400);
			}),
			async (c) => {
				const outcome = await suggestCharts(deps, {
					...c.req.valid("json"),
					userId: c.get("user").id,
					connectionId: c.req.param("id"),
				});
				if (!("error" in outcome)) return c.json(outcome);
				const { error } = outcome;
				switch (error) {
					case "connection-not-found":
						return c.json({ error: "Connection not found" }, 404);
					case "table-not-found":
						return c.json({ error: "Table not found" }, 404);
					case "llm-not-configured":
						return c.json({ error }, 409);
					case "chart-suggestion-failed":
						return c.json({ error }, 502);
					default:
						return error satisfies never;
				}
			},
		);
}
