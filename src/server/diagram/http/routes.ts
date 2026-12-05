import { Hono } from "hono";
import { validator } from "hono/validator";
import type { SessionVariables } from "../../auth/auth.ts";
import { driverErrorResponse } from "../../http/driver-errors.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import { getDiagram } from "../application/queries/get-diagram.ts";

/** Mounted behind requireSession. */
export function diagramRoutes(deps: Parameters<typeof getDiagram>[0]) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof DriverError) return driverErrorResponse(c, error);
			console.error("Diagram request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.get(
			"/:id/diagram",
			validator("query", ({ schema }, c) =>
				Array.isArray(schema)
					? c.json({ error: "Expected a single schema" }, 400)
					: { schema },
			),
			async (c) => {
				const diagram = await getDiagram(deps, {
					userId: c.get("user").id,
					connectionId: c.req.param("id"),
					...c.req.valid("query"),
				});
				if (diagram === undefined)
					return c.json({ error: "Connection not found" }, 404);
				if (diagram === null) return c.json({ error: "Schema not found" }, 404);
				return c.json(diagram);
			},
		);
}
