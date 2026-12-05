import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import { sqlEditorOrigin } from "../application/index.ts";
import { listSqlHistory } from "../application/queries/list-sql-history.ts";

const historySchema = z
	.object({
		origin: z.literal(sqlEditorOrigin),
		connectionId: z.string().min(1).max(128),
		limit: z.coerce.number().int().min(1).max(100).optional(),
		beforeCreatedAt: z.iso.datetime().optional(),
		beforeId: z.string().min(1).max(128).optional(),
	})
	.refine(
		({ beforeCreatedAt, beforeId }) =>
			Boolean(beforeCreatedAt) === Boolean(beforeId),
	);

/** Mounted behind requireSession. */
export function executionRoutes(deps: Parameters<typeof listSqlHistory>[0]) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((_error, c) => {
			console.error("Execution history request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.get(
			"/",
			validator("query", (value, c) => {
				const result = historySchema.safeParse(value);
				return result.success
					? result.data
					: c.json({ error: "Invalid execution history request" }, 400);
			}),
			(c) => {
				const {
					connectionId,
					limit = 50,
					beforeCreatedAt,
					beforeId,
				} = c.req.valid("query");
				const page = listSqlHistory(deps, {
					userId: c.get("user").id,
					connectionId,
					limit,
					before:
						beforeCreatedAt && beforeId
							? { createdAt: new Date(beforeCreatedAt), id: beforeId }
							: undefined,
				});
				c.header("Cache-Control", "no-store");
				return c.json(page);
			},
		);
}
