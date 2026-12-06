import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import { driverErrorResponse } from "../../http/driver-errors.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import {
	type QueryCaps,
	queryLimits,
	sqlStatementSchema,
} from "../application/limits.ts";
import { executeQuery } from "../application/queries/execute-query.ts";
import { getCompletions } from "../application/queries/get-completions.ts";

const { maxRows, timeoutMs, bodyBytes } = queryLimits;
const querySchema = z.object({
	sql: sqlStatementSchema,
	maxRows: z
		.number()
		.int()
		.min(maxRows.min)
		.max(maxRows.max)
		.default(maxRows.default),
	timeoutMs: z
		.number()
		.int()
		.min(timeoutMs.min)
		.max(timeoutMs.max)
		.default(timeoutMs.default),
});

/** Mounted behind requireSession. */
export function queryRoutes(
	openDriver: Parameters<typeof executeQuery>[0],
	structure: Parameters<typeof getCompletions>[0],
	now: () => number,
	caps?: QueryCaps,
) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof DriverError) return driverErrorResponse(c, error);
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "Malformed JSON in request body" }, 400);
			console.error("Query request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.post(
			"/:id/query",
			bodyLimit({
				maxSize: bodyBytes,
				onError: (c) => c.json({ error: "Request body too large" }, 413),
			}),
			validator("json", (value, c) => {
				const result = querySchema.safeParse(value);
				return result.success
					? result.data
					: c.json({ error: "Invalid query request" }, 400);
			}),
			async (c) => {
				const result = await executeQuery(
					openDriver,
					{
						...c.req.valid("json"),
						userId: c.get("user").id,
						connectionId: c.req.param("id"),
						origin: "sql-editor",
					},
					now,
					caps,
				);
				if (result.error === undefined) return c.json(result);
				const { error } = result;
				switch (error) {
					case "too-many-queries":
						return c.json({ error: "Too many queries are running" }, 429, {
							"Retry-After": "1",
						});
					case "connection-not-found":
						return c.json({ error: "Connection not found" }, 404);
					default:
						return error satisfies never;
				}
			},
		)
		.get("/:id/completions", async (c) => {
			const completions = await getCompletions(structure, {
				userId: c.get("user").id,
				connectionId: c.req.param("id"),
			});
			if (!completions) return c.json({ error: "Connection not found" }, 404);
			return c.json(completions);
		});
}
