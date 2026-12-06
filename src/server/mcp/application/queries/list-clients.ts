import type { RequireFeature } from "../../../demo/application/index.ts";
import type { GrantRepository } from "../grant-repository.ts";

export function listClients(
	deps: { grants: GrantRepository; requireFeature: RequireFeature },
	userId: string,
) {
	deps.requireFeature("mcp");
	return deps.grants.list(userId);
}
