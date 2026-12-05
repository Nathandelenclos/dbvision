import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { SessionVariables } from "../../auth/auth.ts";
import { driverErrorResponse } from "../../http/driver-errors.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import { readRows } from "../application/queries/read-rows.ts";
import { rowsSchema } from "./schema.ts";

/** Mounted behind requireSession. */
export function rowsRoutes(deps: Parameters<typeof readRows>[0]) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof DriverError) return driverErrorResponse(c, error);
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "Malformed JSON in request body" }, 400);
			console.error("Rows request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.post(
			"/:id/rows",
			validator("json", (value, c) => {
				const result = rowsSchema.safeParse(value);
				return result.success
					? result.data
					: c.json({ error: "Invalid rows request" }, 400);
			}),
			async (c) => {
				const result = await readRows(deps, {
					...c.req.valid("json"),
					userId: c.get("user").id,
					connectionId: c.req.param("id"),
				});
				switch (result.error) {
					case "connection-not-found":
						return c.json({ error: "Connection not found" }, 404);
					case "table-not-found":
						return c.json({ error: "Table not found" }, 404);
					case "unknown-column":
						return c.json({ error: "Unknown column" }, 400);
					default:
						return c.json(result);
				}
			},
		);
}
