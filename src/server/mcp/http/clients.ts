import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { Auth, SessionVariables } from "../../auth/auth.ts";
import type { ConnectionViews } from "../../connections/application/index.ts";
import {
	grantAccess,
	revokeClient,
} from "../application/commands/client-access.ts";
import type { GrantRepository } from "../application/grant-repository.ts";
import { listClients } from "../application/queries/list-clients.ts";

// Indexed by every refusal, so a new variant fails typecheck until mapped.
const refusals = {
	"client-not-found": "Client not found",
	"connection-not-found": "Connection not found",
} as const;

const grantSchema = z.strictObject({
	oauthQuery: z.string().min(1),
	connectionIds: z.array(z.string().min(1)).min(1),
});

export function mcpClientRoutes(
	auth: Auth,
	deps: {
		grants: GrantRepository;
		connections: ConnectionViews;
		now: () => Date;
	},
) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "Invalid grant request" }, 400);
			console.error("MCP client request failed", {
				errorClass: error.constructor.name,
			});
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.post(
			"/access",
			bodyLimit({
				maxSize: 128 * 1024,
				onError: (c) => c.json({ error: "Request body too large" }, 413),
			}),
			validator("json", (input, c) => {
				const parsed = grantSchema.safeParse(input);
				return parsed.success
					? parsed.data
					: c.json({ error: "Invalid grant request" }, 400);
			}),
			async (c) => {
				const { oauthQuery, connectionIds } = c.req.valid("json");
				const clientIds = new URLSearchParams(oauthQuery).getAll("client_id");
				const [clientId] = clientIds;
				const { secret } = await auth.$context;
				if (
					!clientId ||
					clientIds.length !== 1 ||
					!(await verifyOAuthQueryParams(oauthQuery, secret))
				)
					return c.json({ error: "Invalid OAuth request" }, 400);
				const result = await grantAccess(deps, {
					userId: c.get("user").id,
					clientId,
					connectionIds,
				});
				if (result.ok) return c.body(null, 204);
				return c.json({ error: refusals[result.error] }, 404);
			},
		)
		.get("/clients", (c) => c.json(listClients(deps.grants, c.get("user").id)))
		.delete("/clients/:clientId", (c) => {
			const result = revokeClient(deps.grants, {
				userId: c.get("user").id,
				clientId: c.req.param("clientId"),
			});
			return result.ok
				? c.body(null, 204)
				: c.json({ error: "Client not found" }, 404);
		});
}
