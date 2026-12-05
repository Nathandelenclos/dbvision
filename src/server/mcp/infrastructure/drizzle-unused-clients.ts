import { and, eq, inArray, lt, notExists, sql } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import {
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
} from "../../db/schema.ts";
import type { PurgeUnusedClients } from "../application/commands/sweep-unused-clients.ts";

/**
 * Tables whose rows show a client completed an authorization. A client with a row in any of them is never purged.
 * Add a table here when it records a client's access; do not purge around it.
 */
const tablesThatKeepAClient = [
	oauthConsent,
	oauthAccessToken,
	oauthRefreshToken,
] as const;

/**
 * Anonymous dynamic registration and `/oauth2/authorize` with an arbitrary https `client_id` (CIMD, resolved before the
 * session check) both write `oauth_client` rows. The one predicate below covers them: older than the cutoff and unused.
 * Deleting a client cascades to its resource links. The shared resources are preserved.
 */
export function createUnusedClientPurge(
	db: MetadataDatabase,
): PurgeUnusedClients {
	return (cutoff, limit) => {
		const unused = db
			.select({ id: oauthClient.id })
			.from(oauthClient)
			.where(
				and(
					lt(oauthClient.createdAt, cutoff),
					...tablesThatKeepAClient.map((table) =>
						notExists(
							db
								.select({ one: sql`1` })
								.from(table)
								.where(eq(table.clientId, oauthClient.clientId)),
						),
					),
				),
			)
			// Use the primary-key index so SQLite can stop at the batch limit without sorting.
			.orderBy(oauthClient.id)
			.limit(limit);
		return db.delete(oauthClient).where(inArray(oauthClient.id, unused)).run()
			.changes;
	};
}
