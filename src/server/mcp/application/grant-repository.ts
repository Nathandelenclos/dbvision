import type {
	AuthorizedClient,
	ClientGrantScope,
	ClientNotFound,
} from "../domain/client-grant.ts";

type GrantWriteResult = { readonly ok: true } | ClientNotFound;

export interface GrantRepository {
	list(userId: string): AuthorizedClient[];
	replaceConnections(
		scope: ClientGrantScope,
		connectionIds: readonly string[],
		createdAt: Date,
	): GrantWriteResult;
	revoke(scope: ClientGrantScope): GrantWriteResult;
}
