import type {
	AuthorizedClient,
	ClientGrantScope,
	ClientNotFound,
} from "../domain/client-grant.ts";

type GrantWriteResult = { readonly ok: true } | ClientNotFound;

export interface GrantRepository {
	list(userId: string): AuthorizedClient[];
	hasGrant(userId: string, clientId: string): boolean;
	resolveGrant(scope: ClientGrantScope): readonly string[] | undefined;
	recordUse(scope: ClientGrantScope, now: Date): void;
	replaceConnections(
		scope: ClientGrantScope,
		connectionIds: readonly string[],
		createdAt: Date,
	): void;
	revoke(scope: ClientGrantScope): GrantWriteResult;
}
