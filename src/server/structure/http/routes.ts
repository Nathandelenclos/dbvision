import { Hono } from "hono";
import type { SessionVariables } from "../../auth/auth.ts";
import { driverErrorResponse } from "../../http/driver-errors.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import {
	refreshStructure,
	type StructureRefresh,
} from "../application/commands/refresh-structure.ts";
import {
	getStructureSummary,
	getTableDetail,
	type StructureQueries,
} from "../application/queries/structure.ts";

/** Mounted behind requireSession, with every request scoped to the signed-in user. */
export function structureRoutes(deps: StructureQueries & StructureRefresh) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof DriverError) return driverErrorResponse(c, error);
			console.error("Structure request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.get("/:id/structure", async (c) => {
			const summary = await getStructureSummary(deps, {
				userId: c.get("user").id,
				connectionId: c.req.param("id"),
			});
			return summary
				? c.json(summary)
				: c.json({ error: "Connection not found" }, 404);
		})
		.get("/:id/tables/:schema/:table", async (c) => {
			const { id, schema, table } = c.req.param();
			const detail = await getTableDetail(deps, {
				userId: c.get("user").id,
				connectionId: id,
				schema,
				table,
			});
			if (detail === undefined)
				return c.json({ error: "Connection not found" }, 404);
			return detail
				? c.json(detail)
				: c.json({ error: "Table not found" }, 404);
		})
		.post("/:id/structure/refresh", async (c) => {
			const refreshed = await refreshStructure(deps, {
				userId: c.get("user").id,
				connectionId: c.req.param("id"),
			});
			return refreshed
				? c.body(null, 204)
				: c.json({ error: "Connection not found" }, 404);
		});
}
