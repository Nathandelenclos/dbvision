import type { ClientGrantScope } from "../../domain/client-grant.ts";
import type { GrantRepository } from "../grant-repository.ts";

/** The connections a client may use right now, or undefined without a grant. */
export function resolveGrant(
	grants: Pick<GrantRepository, "resolveGrant" | "recordUse">,
	scope: ClientGrantScope,
	now: Date,
) {
	const connectionIds = grants.resolveGrant(scope);
	if (!connectionIds) return undefined;
	try {
		grants.recordUse(scope, now);
	} catch {
		// Last use is informative: it must not fail a call the grant allows.
		console.error("MCP last use not recorded");
	}
	return connectionIds;
}
