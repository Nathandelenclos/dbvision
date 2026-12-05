import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import type { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import {
	type ConnectionCommandDeps,
	createConnection,
} from "../application/commands/create-connection.ts";
import { deleteConnection } from "../application/commands/delete-connection.ts";
import { updateConnection } from "../application/commands/update-connection.ts";
import {
	type ConnectionQueryDeps,
	type ConnectionView,
	getConnection,
	listConnections,
} from "../application/queries/connection-views.ts";
import {
	type ConnectionTestDeps,
	testConnection,
	testSavedConnection,
} from "../application/queries/test-connection.ts";
import {
	ConnectionNameTakenError,
	InvalidConnectionError,
} from "../domain/connection.ts";
import {
	connectionResponseSchema,
	createConnectionSchema,
	testConnectionSchema,
	testSavedConnectionSchema,
	updateConnectionSchema,
} from "./schemas.ts";

/** Mounted behind `requireSession`: the engines a connection may use, those with a driver. */
export function engineRoutes(
	deps: Pick<ConnectionCommandDeps, "supportedEngines">,
) {
	return new Hono().get("/", (c) => c.json(deps.supportedEngines()));
}

/** Mounted behind `requireSession`. Every route is scoped to the signed-in user. */
export function connectionRoutes(
	deps: ConnectionCommandDeps & ConnectionQueryDeps & ConnectionTestDeps,
) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof InvalidConnectionError)
				return c.json({ error: error.message }, 400);
			if (error instanceof ConnectionNameTakenError)
				return c.json({ error: error.message }, 409);
			if (error instanceof HTTPException && error.status === 400)
				return c.text("Malformed JSON in request body", 400);
			// An unexpected error can include credentials in its message or cause.
			console.error("Connection request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.get("/", async (c) => {
			const views = await listConnections(deps, { userId: c.get("user").id });
			return c.json(views.map(toResponse));
		})
		.post("/", json(createConnectionSchema), async (c) => {
			const userId = c.get("user").id;
			const id = await createConnection(deps, {
				...c.req.valid("json"),
				userId,
			});
			const created = await getConnection(deps, { userId, id });
			return created ? c.json(toResponse(created), 201) : notFound(c);
		})
		.post("/test", json(testConnectionSchema), async (c) =>
			// A failed test answers 200 too: the request worked, and the body carries the engine's error.
			c.json(await testConnection(deps, c.req.valid("json"))),
		)
		.post("/:id/test", json(testSavedConnectionSchema), async (c) => {
			const result = await testSavedConnection(deps, {
				...c.req.valid("json"),
				userId: c.get("user").id,
				id: c.req.param("id"),
			});
			return result ? c.json(result) : notFound(c);
		})
		.get("/:id", async (c) => {
			const found = await getConnection(deps, {
				userId: c.get("user").id,
				id: c.req.param("id"),
			});
			return found ? c.json(toResponse(found)) : notFound(c);
		})
		.patch("/:id", json(updateConnectionSchema), async (c) => {
			const userId = c.get("user").id;
			const id = c.req.param("id");
			const updated =
				(await updateConnection(deps, {
					...c.req.valid("json"),
					userId,
					id,
				})) && (await getConnection(deps, { userId, id }));
			return updated ? c.json(toResponse(updated)) : notFound(c);
		})
		.delete("/:id", async (c) => {
			const deleted = await deleteConnection(deps, {
				userId: c.get("user").id,
				id: c.req.param("id"),
			});
			return deleted ? c.body(null, 204) : notFound(c);
		});
}

function notFound(c: Context) {
	return c.json({ error: "Connection not found" }, 404);
}

/** Parsing drops any field the response schema does not name, so a secret cannot slip into a body. */
function toResponse(view: ConnectionView) {
	return connectionResponseSchema.parse({
		...view,
		createdAt: view.createdAt.toISOString(),
		updatedAt: view.updatedAt.toISOString(),
	});
}

/** Answers 400 with the failed fields when the JSON body does not match `schema`. */
function json<S extends z.ZodType>(schema: S) {
	return validator("json", (value, c) => {
		const result = schema.safeParse(value);
		if (result.success) return result.data;
		return c.json(
			{
				error: "Invalid connection",
				// Path and message only: an issue never echoes the submitted value.
				issues: result.error.issues.map(({ path, message }) => ({
					path,
					message,
				})),
			},
			400,
		);
	});
}
