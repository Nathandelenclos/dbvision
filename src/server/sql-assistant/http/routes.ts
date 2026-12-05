import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import { driverErrorResponse } from "../../http/driver-errors.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import {
	generateSql,
	type SqlGenerationDeps,
} from "../application/queries/generate-sql.ts";

const requestSchema = z.object({
	request: z.string().max(2_000).trim().min(1),
});

export function sqlAssistantRoutes(deps: SqlGenerationDeps) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof DriverError) return driverErrorResponse(c, error);
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "Invalid SQL generation request" }, 400);
			console.error("SQL generation request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.post(
			"/:id/sql/generate",
			bodyLimit({
				maxSize: 16_384,
				onError: (c) => c.json({ error: "Request body too large" }, 413),
			}),
			validator("json", (input, c) => {
				const parsed = requestSchema.safeParse(input);
				return parsed.success
					? parsed.data
					: c.json({ error: "Invalid SQL generation request" }, 400);
			}),
			async (c) => {
				const result = await generateSql(deps, {
					...c.req.valid("json"),
					userId: c.get("user").id,
					connectionId: c.req.param("id"),
				});
				if (!("error" in result)) return c.json(result);
				switch (result.error) {
					case "connection-not-found":
						return c.json({ error: "Connection not found" }, 404);
					case "llm-not-configured":
						return c.json(result, 409);
					case "invalid-generated-sql":
						return c.json(
							{
								...result,
								message: "The provider returned an invalid SQL proposal.",
							},
							502,
						);
					case "sql-generation-failed":
						return c.json(
							{
								...result,
								message:
									"The provider request failed. Check the settings and try again.",
							},
							502,
						);
				}
			},
		);
}
