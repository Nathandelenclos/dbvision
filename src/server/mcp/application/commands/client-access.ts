import type { ConnectionViews } from "../../../connections/application/index.ts";
import type { ClientGrantScope } from "../../domain/client-grant.ts";
import type { GrantRepository } from "../grant-repository.ts";

export async function grantAccess(
	deps: {
		grants: GrantRepository;
		connections: Pick<ConnectionViews, "list">;
		now: () => Date;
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
	return deps.grants.replaceConnections(scope, selected, deps.now());
}

export function revokeClient(grants: GrantRepository, scope: ClientGrantScope) {
	return grants.revoke(scope);
}
