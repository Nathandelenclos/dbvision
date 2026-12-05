import type { GrantRepository } from "../grant-repository.ts";

export function listClients(grants: GrantRepository, userId: string) {
	return grants.list(userId);
}
