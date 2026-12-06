import type { ConnectionViews } from "../../../connections/application/index.ts";
import type { RequireFeature } from "../../../demo/application/index.ts";
import type {
	ClientGrantScope,
	ClientNotFound,
} from "../../domain/client-grant.ts";
import type { GrantRepository } from "../grant-repository.ts";

export type GrantDecision =
	| { readonly ok: true; readonly url: string }
	| ClientNotFound
	| {
			readonly ok: false;
			readonly error: "consent-failed" | "consent-changed";
	  };

export async function grantAccess(
	deps: {
		connections: Pick<ConnectionViews, "list">;
		completeConsent: (
			scope: ClientGrantScope,
			connectionIds: readonly string[],
		) => Promise<GrantDecision>;
		/** Refuses the grant on a public demo, before it does anything (ADR-0019). */
		requireFeature: RequireFeature;
	},
	input: ClientGrantScope & { readonly connectionIds: readonly string[] },
) {
	deps.requireFeature("mcp");
	const scope = { userId: input.userId, clientId: input.clientId };
	const owned = new Set(
		(await deps.connections.list(input.userId)).map(({ id }) => id),
	);
	const selected = [...new Set(input.connectionIds)];
	if (selected.some((id) => !owned.has(id)))
		return { ok: false, error: "connection-not-found" } as const;
	return deps.completeConsent(scope, selected);
}

export function revokeClient(
	deps: { grants: GrantRepository; requireFeature: RequireFeature },
	scope: ClientGrantScope,
) {
	deps.requireFeature("mcp");
	return deps.grants.revoke(scope);
}
