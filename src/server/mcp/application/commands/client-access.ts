import type { ConnectionViews } from "../../../connections/application/index.ts";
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
	},
	input: ClientGrantScope & { readonly connectionIds: readonly string[] },
) {
	const scope = { userId: input.userId, clientId: input.clientId };
	const owned = new Set(
		(await deps.connections.list(input.userId)).map(({ id }) => id),
	);
	const selected = [...new Set(input.connectionIds)];
	if (selected.some((id) => !owned.has(id)))
		return { ok: false, error: "connection-not-found" } as const;
	return deps.completeConsent(scope, selected);
}

export function revokeClient(grants: GrantRepository, scope: ClientGrantScope) {
	return grants.revoke(scope);
}
