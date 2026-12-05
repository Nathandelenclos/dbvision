import type { ConnectionViews } from "../../../connections/application/index.ts";
import type { ClientGrantScope } from "../../domain/client-grant.ts";
import type { ApprovedConsent, GrantRepository } from "../grant-repository.ts";

export async function grantAccess(
	deps: {
		grants: GrantRepository;
		connections: Pick<ConnectionViews, "list">;
		now: () => Date;
		approveConsent: () => Promise<
			(ApprovedConsent & { url: string }) | undefined
		>;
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
	if (!deps.grants.clientExists(scope.clientId))
		return { ok: false, error: "client-not-found" } as const;
	const approved = await deps.approveConsent();
	if (!approved) return { ok: false, error: "consent-failed" } as const;
	const saved = deps.grants.replaceConnections(
		scope,
		selected,
		deps.now(),
		approved,
	);
	return saved.ok ? ({ ok: true, url: approved.url } as const) : saved;
}

export function revokeClient(grants: GrantRepository, scope: ClientGrantScope) {
	return grants.revoke(scope);
}
