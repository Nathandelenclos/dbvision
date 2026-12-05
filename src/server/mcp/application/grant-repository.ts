import type {
	AuthorizedClient,
	ClientGrantScope,
	ClientNotFound,
} from "../domain/client-grant.ts";

type GrantWriteResult = { readonly ok: true } | ClientNotFound;

export type ApprovedConsent = {
	readonly replacing: boolean;
	readonly consent: {
		readonly id: string;
		readonly userId: string;
		readonly clientId: string;
		readonly referenceId?: "" | null;
		readonly scopes: string[];
		readonly resources?: string[] | null;
		readonly requestedUserInfoClaims?: string[] | null;
		readonly createdAt: Date;
		readonly updatedAt: Date;
	};
};

export interface GrantRepository {
	list(userId: string): AuthorizedClient[];
	clientExists(clientId: string): boolean;
	resolveGrant(scope: ClientGrantScope): readonly string[] | undefined;
	recordUse(scope: ClientGrantScope, now: Date): void;
	replaceConnections(
		scope: ClientGrantScope,
		connectionIds: readonly string[],
		createdAt: Date,
		approved: ApprovedConsent,
	):
		| GrantWriteResult
		| { readonly ok: false; readonly error: "consent-changed" };
	revoke(scope: ClientGrantScope): GrantWriteResult;
}
