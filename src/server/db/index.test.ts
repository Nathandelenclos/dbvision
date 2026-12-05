import { randomBytes, randomUUID } from "node:crypto";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { createDrizzleConversationRepository } from "../chat/infrastructure/drizzle-conversation-repository.ts";
import { createSecretBox } from "../crypto/secret-box.ts";
import {
	type MetadataDatabase,
	openDatabase,
	openDatabaseForStartup,
} from "./index.ts";
import {
	chatConversation,
	chatMessage,
	connection,
	mcpGrant,
	mcpGrantConnection,
	oauthClient,
	oauthConsent,
	session,
	user,
} from "./schema.ts";

const dirs: string[] = [];

function tempDir() {
	const dir = mkdtempSync(join(tmpdir(), "dbvision-db-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function tableNames(db: MetadataDatabase) {
	return db.$client
		.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name",
		)
		.pluck()
		.all();
}

function addUser(db: MetadataDatabase, id: string) {
	db.insert(user)
		.values({ id, name: id, email: `${id}@example.com` })
		.run();
}

function addSession(db: MetadataDatabase, userId: string) {
	db.insert(session)
		.values({
			id: randomUUID(),
			token: randomUUID(),
			userId,
			expiresAt: new Date(Date.now() + 60_000),
			updatedAt: new Date(),
		})
		.run();
}

function addConnection(db: MetadataDatabase, userId: string) {
	db.insert(connection)
		.values({
			id: randomUUID(),
			userId,
			name: "Notes",
			engine: "sqlite",
			file: "notes.db",
		})
		.run();
}

function connectionsOf(db: MetadataDatabase, userId: string) {
	return db
		.select()
		.from(connection)
		.where(eq(connection.userId, userId))
		.all();
}

function userIds(db: MetadataDatabase) {
	return db
		.select()
		.from(user)
		.all()
		.map((u) => u.id);
}

function deleteUser(db: MetadataDatabase, id: string) {
	db.delete(user).where(eq(user.id, id)).run();
}

function sessionsOf(db: MetadataDatabase, userId: string) {
	return db.select().from(session).where(eq(session.userId, userId)).all();
}

/** Another process holding an open read transaction on the database file. */
function startReading(dataDir: string) {
	const reader = new Database(join(dataDir, "dbvision.db"));
	reader.exec("BEGIN");
	reader.prepare("SELECT count(*) FROM user").get();
	return {
		stop() {
			reader.exec("COMMIT");
			reader.close();
		},
	};
}

/** Makes a write fail at once when the file is locked, instead of waiting for the lock. */
function failInsteadOfWaiting(db: MetadataDatabase) {
	db.$client.pragma("busy_timeout = 0");
}

/** A migrations folder whose only migration is invalid SQL. */
function brokenMigrations() {
	const migrations = tempDir();
	mkdirSync(join(migrations, "meta"));
	const journal = {
		version: "7",
		dialect: "sqlite",
		entries: [
			{ idx: 0, version: "6", when: 1, tag: "0000_broken", breakpoints: true },
		],
	};
	writeFileSync(
		join(migrations, "meta", "_journal.json"),
		JSON.stringify(journal),
	);
	writeFileSync(join(migrations, "0000_broken.sql"), "CREATE TABLE broken (");
	return migrations;
}

function migrationsThrough(index: number) {
	const migrations = tempDir();
	mkdirSync(join(migrations, "meta"));
	const journal: { entries: { idx: number; tag: string }[] } = JSON.parse(
		readFileSync(
			new URL("../../../drizzle/meta/_journal.json", import.meta.url),
			"utf8",
		),
	);
	const entries = journal.entries.filter(({ idx }) => idx <= index);
	for (const { tag } of entries)
		copyFileSync(
			new URL(`../../../drizzle/${tag}.sql`, import.meta.url),
			join(migrations, `${tag}.sql`),
		);
	writeFileSync(
		join(migrations, "meta", "_journal.json"),
		JSON.stringify({ ...journal, entries }),
	);
	return migrations;
}

describe("metadata database", () => {
	it("creates every table in the data directory on first start", () => {
		const dataDir = join(tempDir(), "data");

		const db = openDatabase(dataDir);

		expect(tableNames(db)).toEqual([
			"account",
			"chat_conversation",
			"chat_message",
			"connection",
			"execution",
			"jwks",
			"llm_settings",
			"mcp_grant",
			"mcp_grant_connection",
			"oauth_access_token",
			"oauth_client",
			"oauth_client_assertion",
			"oauth_client_resource",
			"oauth_consent",
			"oauth_refresh_token",
			"oauth_resource",
			"session",
			"user",
			"verification",
		]);
		expect(db.$client.name).toBe(join(dataDir, "dbvision.db"));
		db.$client.close();
	});

	it("adds chat tables to a populated 0005 database at startup", async () => {
		const dataDir = tempDir();
		const previous = openDatabase(dataDir, migrationsThrough(5));
		try {
			addUser(previous, "ada");
			addConnection(previous, "ada");
			expect(tableNames(previous)).not.toContain("chat_conversation");
		} finally {
			previous.$client.close();
		}

		const current = await openDatabaseForStartup(dataDir);
		try {
			expect(userIds(current)).toEqual(["ada"]);
			expect(connectionsOf(current, "ada")).toMatchObject([
				{ name: "Notes", file: "notes.db" },
			]);
			expect(current.select().from(chatConversation).all()).toEqual([]);
			expect(current.select().from(chatMessage).all()).toEqual([]);
		} finally {
			current.$client.close();
		}
	});

	it("adds only the MCP grant tables to a populated 0006 database at startup", async () => {
		const dataDir = tempDir();
		const previous = openDatabase(dataDir, migrationsThrough(6));
		const tables = tableNames(previous);
		try {
			addUser(previous, "ada");
			addConnection(previous, "ada");
			previous
				.insert(oauthClient)
				.values({ id: "client-row", clientId: "client", redirectUris: [] })
				.run();
			previous
				.insert(oauthConsent)
				.values({
					id: "consent",
					clientId: "client",
					userId: "ada",
					scopes: ["offline_access"],
					createdAt: new Date(0),
					updatedAt: new Date(0),
				})
				.run();
		} finally {
			previous.$client.close();
		}

		const current = await openDatabaseForStartup(dataDir);
		try {
			expect(tables).not.toContain("mcp_grant");
			expect(tableNames(current)).toEqual(
				[...tables, "mcp_grant", "mcp_grant_connection"].sort(),
			);
			expect(userIds(current)).toEqual(["ada"]);
			expect(connectionsOf(current, "ada")).toMatchObject([{ name: "Notes" }]);
			expect(current.select().from(oauthConsent).all()).toMatchObject([
				{ clientId: "client", userId: "ada", scopes: ["offline_access"] },
			]);
			expect(await current.$count(mcpGrant)).toBe(0);
			expect(await current.$count(mcpGrantConnection)).toBe(0);
		} finally {
			current.$client.close();
		}
	});

	it("deletes conversations and messages when their connection is removed", async () => {
		const db = openDatabase(tempDir());
		try {
			addUser(db, "ada");
			addConnection(db, "ada");
			const [saved] = connectionsOf(db, "ada");
			expect(saved).toBeDefined();
			if (!saved) throw new Error("Missing connection fixture");
			const history = createDrizzleConversationRepository(
				db,
				createSecretBox(randomBytes(32)),
			);
			const scope = {
				userId: "ada",
				connectionId: saved.id,
				conversationId: "conversation",
			};
			await history.create(scope, "Question");
			await history.appendTurn(scope, [
				{
					id: "message",
					role: "user",
					parts: [{ type: "text", text: "Question" }],
				},
			]);

			db.delete(connection).where(eq(connection.id, saved.id)).run();

			expect(db.select().from(chatConversation).all()).toEqual([]);
			expect(db.select().from(chatMessage).all()).toEqual([]);
		} finally {
			db.$client.close();
		}
	});

	it.each([
		[
			"connection",
			1,
			(db: MetadataDatabase, connectionId: string) =>
				db.delete(connection).where(eq(connection.id, connectionId)).run(),
		],
		[
			"OAuth client",
			0,
			(db: MetadataDatabase) =>
				db.delete(oauthClient).where(eq(oauthClient.clientId, "client")).run(),
		],
		["user", 0, (db: MetadataDatabase) => deleteUser(db, "ada")],
	] as const)(
		"cleans MCP grants when their %s is deleted",
		async (_name, remainingGrants, remove) => {
			const db = openDatabase(tempDir());
			try {
				addUser(db, "ada");
				addConnection(db, "ada");
				const [saved] = connectionsOf(db, "ada");
				if (!saved) throw new Error("Missing connection fixture");
				db.insert(oauthClient)
					.values({ id: "client-row", clientId: "client", redirectUris: [] })
					.run();
				const scope = { userId: "ada", clientId: "client" };
				db.insert(mcpGrant)
					.values({ ...scope, createdAt: new Date(0) })
					.run();
				db.insert(mcpGrantConnection)
					.values({ ...scope, connectionId: saved.id })
					.run();

				remove(db, saved.id);

				expect(await db.$count(mcpGrantConnection)).toBe(0);
				// A deleted connection leaves an empty grant that stays revocable.
				expect(await db.$count(mcpGrant)).toBe(remainingGrants);
			} finally {
				db.$client.close();
			}
		},
	);

	it("keeps a new data directory private to the server's user", () => {
		const dataDir = join(tempDir(), "data");

		openDatabase(dataDir).$client.close();

		expect(statSync(dataDir).mode & 0o777).toBe(0o700);
	});

	it("keeps the database files private to the server's user", () => {
		const dataDir = tempDir();
		const db = openDatabase(dataDir);
		addUser(db, "ada");

		const modes = ["dbvision.db", "dbvision.db-wal", "dbvision.db-shm"].map(
			(file) => statSync(join(dataDir, file)).mode & 0o777,
		);

		expect(modes).toEqual([0o600, 0o600, 0o600]);
		db.$client.close();
	});

	it("keeps existing data across restarts", () => {
		const dataDir = tempDir();
		const first = openDatabase(dataDir);
		addUser(first, "ada");
		first.$client.close();

		const db = openDatabase(dataDir);

		expect(userIds(db)).toEqual(["ada"]);
		db.$client.close();
	});

	it("deletes a user's sessions with the user", () => {
		const db = openDatabase(tempDir());
		addUser(db, "ada");
		addSession(db, "ada");

		deleteUser(db, "ada");

		expect(sessionsOf(db, "ada")).toEqual([]);
		db.$client.close();
	});

	it("deletes a user's connections with the user", () => {
		const db = openDatabase(tempDir());
		addUser(db, "ada");
		addConnection(db, "ada");

		deleteUser(db, "ada");

		expect(connectionsOf(db, "ada")).toEqual([]);
		db.$client.close();
	});

	it("lets the server write while another process reads", () => {
		const dataDir = tempDir();
		const db = openDatabase(dataDir);
		const reader = startReading(dataDir);
		failInsteadOfWaiting(db);

		expect(() => addUser(db, "ada")).not.toThrow();
		reader.stop();
		db.$client.close();
	});

	it("refuses to start when a migration fails", () => {
		expect(() => openDatabase(tempDir(), brokenMigrations())).toThrow();
	});
});
