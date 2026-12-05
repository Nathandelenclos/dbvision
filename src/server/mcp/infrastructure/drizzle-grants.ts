import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import {
	connection,
	mcpGrant,
	mcpGrantConnection,
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
} from "../../db/schema.ts";
import type { GrantRepository } from "../application/grant-repository.ts";
import type {
	AuthorizedClient,
	ClientGrantScope,
} from "../domain/client-grant.ts";

function forClient(
	table:
		| typeof mcpGrant
		| typeof mcpGrantConnection
		| typeof oauthConsent
		| typeof oauthAccessToken
		| typeof oauthRefreshToken,
	scope: ClientGrantScope,
) {
	return and(
		eq(table.userId, scope.userId),
		eq(table.clientId, scope.clientId),
	);
}

export function createDrizzleGrants(db: MetadataDatabase): GrantRepository {
	function clientExists(clientId: string) {
		return (
			db
				.select({ id: oauthClient.id })
				.from(oauthClient)
				.where(eq(oauthClient.clientId, clientId))
				.get() !== undefined
		);
	}

	return {
		clientExists,
		list(userId) {
			const consent = db
				.select({ id: oauthConsent.id })
				.from(oauthConsent)
				.where(
					and(
						eq(oauthConsent.clientId, mcpGrant.clientId),
						eq(oauthConsent.userId, mcpGrant.userId),
						or(
							isNull(oauthConsent.referenceId),
							eq(oauthConsent.referenceId, ""),
						),
					),
				)
				.orderBy(desc(oauthConsent.updatedAt), oauthConsent.id)
				.limit(1);
			const rows = db
				.select({
					clientId: mcpGrant.clientId,
					name: oauthClient.name,
					website: oauthClient.uri,
					discovery: oauthClient.clientDiscoveryId,
					scopes: oauthConsent.scopes,
					savedConnection: { id: connection.id, name: connection.name },
					authorizedAt: mcpGrant.createdAt,
					lastUsedAt: mcpGrant.lastUsedAt,
				})
				.from(mcpGrant)
				.innerJoin(oauthClient, eq(oauthClient.clientId, mcpGrant.clientId))
				.leftJoin(oauthConsent, eq(oauthConsent.id, consent))
				.leftJoin(
					mcpGrantConnection,
					and(
						eq(mcpGrantConnection.userId, mcpGrant.userId),
						eq(mcpGrantConnection.clientId, mcpGrant.clientId),
					),
				)
				.leftJoin(
					connection,
					and(
						eq(connection.id, mcpGrantConnection.connectionId),
						eq(connection.userId, mcpGrant.userId),
					),
				)
				.where(eq(mcpGrant.userId, userId))
				.orderBy(oauthClient.name, mcpGrant.clientId, connection.name)
				.all();
			const clients = new Map<string, AuthorizedClient>();
			for (const { discovery, scopes, savedConnection, ...row } of rows) {
				let client = clients.get(row.clientId);
				if (!client) {
					// Better Auth serializes SQLite arrays before Drizzle's JSON mapping.
					const consentScopes: unknown =
						typeof scopes === "string" ? JSON.parse(scopes) : scopes;
					client = {
						...row,
						registration: discovery === "cimd" ? "cimd" : "dcr",
						scopes: Array.isArray(consentScopes)
							? consentScopes.filter((scope) => typeof scope === "string")
							: [],
						connections: [],
					};
					clients.set(row.clientId, client);
				}
				if (savedConnection) client.connections.push(savedConnection);
			}
			return [...clients.values()];
		},

		resolveGrant(scope) {
			const rows = db
				.select({ id: mcpGrantConnection.connectionId })
				.from(mcpGrant)
				.leftJoin(
					mcpGrantConnection,
					and(
						eq(mcpGrantConnection.userId, mcpGrant.userId),
						eq(mcpGrantConnection.clientId, mcpGrant.clientId),
					),
				)
				.where(forClient(mcpGrant, scope))
				.all();
			if (rows.length === 0) return undefined;
			return rows.flatMap(({ id }) => (id === null ? [] : [id]));
		},

		recordUse(scope, now) {
			db.update(mcpGrant)
				.set({ lastUsedAt: now })
				.where(
					and(
						forClient(mcpGrant, scope),
						or(
							isNull(mcpGrant.lastUsedAt),
							lt(mcpGrant.lastUsedAt, new Date(now.getTime() - 60_000)),
						),
					),
				)
				.run();
		},

		replaceConnections(
			scope,
			connectionIds,
			createdAt,
			{ consent, replacing },
		) {
			return db.transaction(
				(tx) => {
					if (!clientExists(scope.clientId))
						return { ok: false, error: "client-not-found" };
					if (replacing) {
						const changed = tx
							.update(oauthConsent)
							.set(consent)
							.where(
								and(
									forClient(oauthConsent, scope),
									eq(oauthConsent.id, consent.id),
								),
							)
							.run();
						if (changed.changes === 0)
							return { ok: false, error: "consent-changed" };
					} else {
						const existing = tx
							.select({ id: oauthConsent.id })
							.from(oauthConsent)
							.where(forClient(oauthConsent, scope))
							.get();
						if (existing) return { ok: false, error: "consent-changed" };
						tx.insert(oauthConsent).values(consent).run();
					}
					tx.insert(mcpGrant)
						.values({ ...scope, createdAt })
						.onConflictDoNothing()
						.run();
					tx.delete(mcpGrantConnection)
						.where(forClient(mcpGrantConnection, scope))
						.run();
					tx.insert(mcpGrantConnection)
						.values(
							connectionIds.map((connectionId) => ({ ...scope, connectionId })),
						)
						.run();
					return { ok: true };
				},
				{ behavior: "immediate" },
			);
		},

		revoke(scope) {
			return db.transaction((tx) => {
				const removed = tx
					.delete(mcpGrant)
					.where(forClient(mcpGrant, scope))
					.run();
				if (removed.changes === 0)
					return { ok: false, error: "client-not-found" };
				tx.delete(oauthConsent).where(forClient(oauthConsent, scope)).run();
				tx.delete(oauthAccessToken)
					.where(forClient(oauthAccessToken, scope))
					.run();
				tx.delete(oauthRefreshToken)
					.where(forClient(oauthRefreshToken, scope))
					.run();
				return { ok: true };
			});
		},
	};
}
