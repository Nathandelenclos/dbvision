import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { everyFeature } from "../../../demo/application/index.ts";
import {
	type Connection,
	InvalidConnectionError,
} from "../../domain/connection.ts";
import type { ConnectionRepository } from "../../domain/connection-repository.ts";
import { createConnection } from "./create-connection.ts";
import { deleteConnection } from "./delete-connection.ts";
import { updateConnection } from "./update-connection.ts";

const shop = {
	engine: "postgres",
	host: "db.internal",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "require",
} as const;

const password = randomBytes(8).toString("hex");
const replacement = randomBytes(8).toString("hex");

/** Keeps connections and their passwords in memory, as plaintext, so tests can read both. */
function start() {
	const connections = new Map<string, Connection>();
	const passwords = new Map<string, string | null>();
	const repository: ConnectionRepository = {
		async add(connection, password) {
			connections.set(connection.id, connection);
			passwords.set(connection.id, password);
		},
		async update(userId, id, change) {
			const current = connections.get(id);
			if (!current || current.userId !== userId) return false;
			const { connection, password } = change(current);
			connections.set(id, connection);
			if (password !== undefined) passwords.set(id, password);
			return true;
		},
		async remove(userId, id) {
			if (connections.get(id)?.userId !== userId) return false;
			passwords.delete(id);
			return connections.delete(id);
		},
	};
	const evict = vi.fn();
	const deps = {
		repository,
		supportedEngines: () => ["postgres", "sqlite"] as const,
		createId: () => "connection-id",
		drivers: { evict },
		requireFeature: everyFeature,
	};
	return { deps, connections, passwords, evict };
}

describe("creating a connection", () => {
	it("saves it for the user with its password", async () => {
		const { deps, connections, passwords } = start();

		const id = await createConnection(deps, {
			...shop,
			userId: "ada",
			name: "Shop",
			password,
		});

		expect(connections.get(id)).toEqual({
			id,
			userId: "ada",
			name: "Shop",
			aiDataMode: "schema",
			target: shop,
		});
		expect(id).toBe("connection-id");
		expect(passwords.get(id)).toBe(password);
	});

	it("saves no password when none is given", async () => {
		const { deps, passwords } = start();

		const id = await createConnection(deps, {
			...shop,
			userId: "ada",
			name: "Shop",
		});

		expect(passwords.get(id)).toBeNull();
	});

	it("saves a SQLite connection without the password it was given", async () => {
		const { deps, passwords } = start();

		const id = await createConnection(deps, {
			engine: "sqlite",
			file: "notes.db",
			userId: "ada",
			name: "Notes",
			password,
		});

		expect(passwords.get(id)).toBeNull();
	});

	it("refuses an engine that has no driver and saves nothing", async () => {
		const { deps, connections } = start();

		await expect(
			createConnection(deps, {
				...shop,
				engine: "mysql",
				userId: "ada",
				name: "Shop",
			}),
		).rejects.toThrow(InvalidConnectionError);
		expect(connections.size).toBe(0);
	});
});

describe("updating a connection", () => {
	async function saved() {
		const started = start();
		const id = await createConnection(started.deps, {
			...shop,
			userId: "ada",
			name: "Shop",
			password,
		});
		return { ...started, id };
	}

	it("keeps both changes when independent patches overlap", async () => {
		const { deps, connections, id } = await saved();

		await Promise.all([
			updateConnection(deps, { userId: "ada", id, name: "Renamed" }),
			updateConnection(deps, { userId: "ada", id, database: "archive" }),
		]);

		expect(connections.get(id)).toMatchObject({
			name: "Renamed",
			target: { database: "archive" },
		});
	});

	it("changes the given fields and keeps the others, password included", async () => {
		const { deps, connections, passwords, id } = await saved();

		const updated = await updateConnection(deps, {
			userId: "ada",
			id,
			database: "archive",
		});

		expect(updated).toBe(true);
		expect(connections.get(id)).toEqual({
			id,
			userId: "ada",
			name: "Shop",
			aiDataMode: "schema",
			target: { ...shop, database: "archive" },
		});
		expect(passwords.get(id)).toBe(password);
	});

	it("replaces the password when a new one is given", async () => {
		const { deps, passwords, id } = await saved();

		await updateConnection(deps, { userId: "ada", id, password: replacement });

		expect(passwords.get(id)).toBe(replacement);
	});

	it("removes the password when null is given", async () => {
		const { deps, passwords, id } = await saved();

		await updateConnection(deps, { userId: "ada", id, password: null });

		expect(passwords.get(id)).toBeNull();
	});

	it("removes the password when the connection moves to SQLite", async () => {
		const { deps, connections, passwords, id } = await saved();

		await updateConnection(deps, {
			userId: "ada",
			id,
			engine: "sqlite",
			file: "shop.db",
			password: null,
		});

		expect(connections.get(id)?.target).toEqual({
			engine: "sqlite",
			file: "shop.db",
		});
		expect(passwords.get(id)).toBeNull();
	});

	it("refuses a change the engine cannot work with and keeps the connection as it was", async () => {
		const { deps, connections, id } = await saved();
		const before = connections.get(id);

		await expect(
			updateConnection(deps, { userId: "ada", id, engine: "mssql" }),
		).rejects.toThrow(InvalidConnectionError);
		expect(connections.get(id)).toBe(before);
	});

	it("closes the driver built from the previous settings", async () => {
		const { deps, evict, id } = await saved();

		await updateConnection(deps, {
			userId: "ada",
			id,
			database: "archive",
		});

		expect(evict).toHaveBeenCalledExactlyOnceWith("ada", id);
	});

	it("keeps the driver when the change is refused", async () => {
		const { deps, evict, id } = await saved();

		await expect(
			updateConnection(deps, { userId: "ada", id, engine: "mssql" }),
		).rejects.toThrow(InvalidConnectionError);

		expect(evict).not.toHaveBeenCalled();
	});

	it("does not touch another user's connection", async () => {
		const { deps, connections, passwords, evict, id } = await saved();
		const before = connections.get(id);

		const updated = await updateConnection(deps, {
			userId: "grace",
			id,
			name: "Mine now",
			password: null,
		});

		expect(updated).toBe(false);
		expect(connections.get(id)).toBe(before);
		expect(passwords.get(id)).toBe(password);
		expect(evict).not.toHaveBeenCalled();
	});
});

describe("deleting a connection", () => {
	it("removes the user's connection", async () => {
		const { deps, connections } = start();
		const id = await createConnection(deps, {
			...shop,
			userId: "ada",
			name: "Shop",
		});

		expect(await deleteConnection(deps, { userId: "ada", id })).toBe(true);
		expect(connections.has(id)).toBe(false);
	});

	it("closes the driver of the deleted connection", async () => {
		const { deps, evict } = start();
		const id = await createConnection(deps, {
			...shop,
			userId: "ada",
			name: "Shop",
		});

		await deleteConnection(deps, { userId: "ada", id });

		expect(evict).toHaveBeenCalledExactlyOnceWith("ada", id);
	});

	it("leaves another user's connection and its driver in place", async () => {
		const { deps, connections, evict } = start();
		const id = await createConnection(deps, {
			...shop,
			userId: "ada",
			name: "Shop",
		});

		expect(await deleteConnection(deps, { userId: "grace", id })).toBe(false);
		expect(connections.has(id)).toBe(true);
		expect(evict).not.toHaveBeenCalled();
	});
});
