import { expect, it, onTestFinished } from "vitest";
import { openDatabase } from "../../db/index.ts";
import {
	mcpGrant,
	oauthAccessToken,
	oauthClient,
	oauthClientResource,
	oauthConsent,
	oauthRefreshToken,
	oauthResource,
	user,
} from "../../db/schema.ts";
import { newDataDir } from "../../testing/app.ts";
import { createUnusedClientPurge } from "./drizzle-unused-clients.ts";

const hour = 3_600_000;
const now = new Date(1_000 * hour);
const cutoff = new Date(now.getTime() - 24 * hour);
const old = new Date(cutoff.getTime() - hour);

function store() {
	const db = openDatabase(newDataDir());
	onTestFinished(() => {
		db.$client.close();
	});
	db.insert(user)
		.values({ id: "ada", name: "Ada", email: "ada@example.com" })
		.run();
	function addClient(
		clientId: string,
		options: {
			createdAt?: Date | null;
			userId?: string;
			clientDiscoveryId?: string;
		} = {},
	) {
		db.insert(oauthClient)
			.values({
				id: `row-${clientId}`,
				clientId,
				redirectUris: ["http://127.0.0.1:8080/callback"],
				createdAt: options.createdAt === undefined ? old : options.createdAt,
				userId: options.userId,
				clientDiscoveryId: options.clientDiscoveryId,
			})
			.run();
	}
	function clientIds() {
		return db
			.select({ clientId: oauthClient.clientId })
			.from(oauthClient)
			.orderBy(oauthClient.clientId)
			.all()
			.map((row) => row.clientId);
	}
	return {
		db,
		addClient,
		clientIds,
		purge: createUnusedClientPurge(db),
	};
}

it("deletes old registered clients and cached CIMD clients that never completed an authorization", () => {
	const { addClient, clientIds, purge } = store();
	addClient("dynamic");
	addClient("https://client.example/metadata.json", {
		clientDiscoveryId: "cimd",
	});
	addClient("owned", { userId: "ada" });

	expect(purge(cutoff, 500)).toBe(3);
	expect(clientIds()).toEqual([]);
});

it("keeps a client that is exactly 24 hours old or younger", () => {
	const { addClient, clientIds, purge } = store();
	addClient("at-cutoff", { createdAt: cutoff });
	addClient("recent", { createdAt: new Date(cutoff.getTime() + 1) });
	addClient("undated", { createdAt: null });

	expect(purge(cutoff, 500)).toBe(0);
	expect(clientIds()).toEqual(["at-cutoff", "recent", "undated"]);
});

it("keeps an old client that has a consent, an access token or a refresh token", () => {
	const { db, addClient, clientIds, purge } = store();
	for (const clientId of ["consented", "access", "refresh", "unused"])
		addClient(clientId);
	db.insert(oauthConsent)
		.values({
			id: "consent",
			clientId: "consented",
			userId: "ada",
			scopes: ["offline_access"],
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(oauthAccessToken)
		.values({
			id: "access-token",
			token: "access-hash",
			clientId: "access",
			expiresAt: now,
			createdAt: now,
			scopes: [],
		})
		.run();
	db.insert(oauthRefreshToken)
		.values({
			id: "refresh-token",
			token: "refresh-hash",
			clientId: "refresh",
			userId: "ada",
			expiresAt: now,
			createdAt: now,
			scopes: [],
		})
		.run();

	expect(purge(cutoff, 500)).toBe(1);
	expect(clientIds()).toEqual(["access", "consented", "refresh"]);
	expect(db.select().from(oauthConsent).all()).toHaveLength(1);
	expect(db.select().from(oauthAccessToken).all()).toHaveLength(1);
	expect(db.select().from(oauthRefreshToken).all()).toHaveLength(1);
});

it("keeps an old client whose only authorization record is an MCP grant", () => {
	const { db, addClient, clientIds, purge } = store();
	addClient("granted");
	addClient("unused");
	db.insert(mcpGrant)
		.values({ userId: "ada", clientId: "granted", createdAt: now })
		.run();

	expect(purge(cutoff, 500)).toBe(1);
	expect(clientIds()).toEqual(["granted"]);
	expect(db.select().from(mcpGrant).all()).toMatchObject([
		{ userId: "ada", clientId: "granted" },
	]);
});

it("removes a purged client's resource link and preserves the shared resource", () => {
	const { db, addClient, purge } = store();
	const resource = {
		id: "mcp-resource",
		identifier: "https://dbvision.example.test/mcp",
		name: "MCP",
	};
	addClient("unused");
	addClient("recent", { createdAt: now });
	db.insert(oauthResource).values(resource).run();
	db.insert(oauthClientResource)
		.values(
			["unused", "recent"].map((clientId) => ({
				id: clientId,
				clientId,
				resourceId: resource.identifier,
			})),
		)
		.run();

	expect(purge(cutoff, 500)).toBe(1);
	expect(db.select().from(oauthResource).all()).toMatchObject([resource]);
	expect(db.select().from(oauthClientResource).all()).toMatchObject([
		{ clientId: "recent", resourceId: resource.identifier },
	]);
});

it("keeps a client used by another user's consent even when its owner has none", () => {
	const { db, addClient, clientIds, purge } = store();
	db.insert(user)
		.values({ id: "bob", name: "Bob", email: "bob@example.com" })
		.run();
	addClient("shared", { userId: "ada" });
	db.insert(oauthConsent)
		.values({
			id: "consent",
			clientId: "shared",
			userId: "bob",
			scopes: [],
			createdAt: now,
			updatedAt: now,
		})
		.run();

	expect(purge(cutoff, 500)).toBe(0);
	expect(clientIds()).toEqual(["shared"]);
});

it("deletes at most the batch size in client row ID order", () => {
	const { addClient, clientIds, purge } = store();
	for (let index = 0; index < 3; index++)
		addClient(`client-${index}`, {
			createdAt: new Date(old.getTime() - index * hour),
		});

	expect(purge(cutoff, 2)).toBe(2);
	expect(clientIds()).toEqual(["client-2"]);
	expect(purge(cutoff, 2)).toBe(1);
	expect(clientIds()).toEqual([]);
});
