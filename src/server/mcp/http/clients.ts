import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { Auth, SessionVariables } from "../../auth/auth.ts";
import type { ConnectionViews } from "../../connections/application/index.ts";
import type { RequireFeature } from "../../demo/application/index.ts";
import {
	type GrantDecision,
	grantAccess,
	revokeClient,
} from "../application/commands/client-access.ts";
import type { GrantRepository } from "../application/grant-repository.ts";
import { listClients } from "../application/queries/list-clients.ts";
import type { ClientGrantScope } from "../domain/client-grant.ts";

// Indexed by every refusal, so a new variant fails typecheck until mapped.
const refusals = {
	"client-not-found": { message: "Client not found", status: 404 },
	"connection-not-found": { message: "Connection not found", status: 404 },
	"consent-failed": { message: "Could not authorize the client", status: 400 },
	"consent-changed": {
		message: "This consent request is no longer current",
		status: 409,
	},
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
		completeConsent: (
			scope: ClientGrantScope,
			connectionIds: readonly string[],
			oauthQuery: string,
			request: Request,
		) => Promise<GrantDecision>;
		requireFeature: RequireFeature;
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
				const result = await grantAccess(
					{
						connections: deps.connections,
						requireFeature: deps.requireFeature,
						completeConsent: (scope, selected) =>
							deps.completeConsent(scope, selected, oauthQuery, c.req.raw),
					},
					{ userId: c.get("user").id, clientId, connectionIds },
				);
				if (result.ok)
					return c.json({ url: result.url }, 200, {
						"Cache-Control": "no-store",
					});
				const refusal = refusals[result.error];
				return c.json({ error: refusal.message }, refusal.status);
			},
		)
		.get("/clients", (c) => c.json(listClients(deps, c.get("user").id)))
		.delete("/clients/:clientId", (c) => {
			const result = revokeClient(deps, {
				userId: c.get("user").id,
				clientId: c.req.param("clientId"),
			});
			return result.ok
				? c.body(null, 204)
				: c.json({ error: "Client not found" }, 404);
		});
}
