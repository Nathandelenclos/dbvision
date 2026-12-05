import { randomBytes } from "node:crypto";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSecretBox, type SealedSecret } from "./crypto/secret-box.ts";
import { type MetadataDatabase, openDatabase } from "./db/index.ts";
import { connection, user } from "./db/schema.ts";
import { newDataDir, newSecret } from "./testing/app.ts";

vi.mock("@hono/node-server", () => ({ serve: vi.fn() }));

const opened: MetadataDatabase[] = [];

vi.mock("./db/index.ts", async (importOriginal) => {
	const db = await importOriginal<typeof import("./db/index.ts")>();
	return {
		openDatabase(...args: Parameters<typeof db.openDatabase>) {
			const database = db.openDatabase(...args);
			opened.push(database);
			return database;
		},
	};
});

function closeDatabases() {
	for (const db of opened.splice(0)) db.$client.close();
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("DBVISION_DATA_DIR", newDataDir());
	vi.stubEnv("DBVISION_SQLITE_DIR", undefined);
	vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
	vi.stubEnv("BETTER_AUTH_SECRET", newSecret());
	vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
	closeDatabases();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

function configureKeys(current: Buffer, previous?: Buffer) {
	vi.stubEnv("DBVISION_MASTER_KEY", current.toString("base64"));
	vi.stubEnv("DBVISION_PREVIOUS_MASTER_KEY", previous?.toString("base64"));
}

function seedConnections(...passwords: (SealedSecret | null)[]) {
	const db = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
	db.insert(user)
		.values({ id: "owner", name: "Owner", email: "owner@example.test" })
		.run();
	db.insert(connection)
		.values(
			passwords.map((password, index) => ({
				id: `connection-${index}`,
				userId: "owner",
				name: `Connection ${index}`,
				engine: password === null ? ("sqlite" as const) : ("postgres" as const),
				password,
				updatedAt: new Date(0),
			})),
		)
		.run();
	closeDatabases();
}

function readConnections() {
	const db = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
	const rows = db.select().from(connection).orderBy(connection.id).all();
	closeDatabases();
	return rows;
}

function start() {
	vi.resetModules();
	return import("./main.ts");
}

it("re-seals every password before listening and can restart with just the current key", async () => {
	const current = randomBytes(32);
	const previous = randomBytes(32);
	const previousBox = createSecretBox(previous);
	const currentBox = createSecretBox(current);
	const first = newSecret();
	const second = newSecret();
	const passwords = [first, second, "", null];
	const oldValues = [
		previousBox.seal(first),
		previousBox.seal(second),
		currentBox.seal(""),
		null,
	];
	seedConnections(...oldValues);
	configureKeys(current, previous);

	await start();

	expect(serve).toHaveBeenCalledOnce();
	expect(console.log).toHaveBeenCalledWith(
		"Re-sealed 3 secrets with the current master key. Remove DBVISION_PREVIOUS_MASTER_KEY and restart.",
	);
	expect(console.log).toHaveBeenCalledBefore(vi.mocked(serve));
	const rotated = readConnections();
	expect(
		rotated.map(({ password }, index) => password !== oldValues[index]),
	).toEqual([true, true, true, false]);
	expect(rotated.every((row) => row.updatedAt.getTime() === 0)).toBe(true);

	configureKeys(current);
	vi.clearAllMocks();
	await start();

	expect(serve).toHaveBeenCalledOnce();
	expect(console.log).not.toHaveBeenCalled();
	const restarted = readConnections();
	expect(restarted).toEqual(rotated);
	const readable = restarted.map(({ password }, index) => {
		if (password === null) return passwords[index] === null;
		expect(() => previousBox.open(password)).toThrow();
		return currentBox.open(password) === passwords[index];
	});
	expect(readable).toEqual([true, true, true, true]);
});

it("rolls back every change and never listens when neither key can open a row", async () => {
	const current = randomBytes(32);
	const previous = randomBytes(32);
	const previousBox = createSecretBox(previous);
	seedConnections(
		previousBox.seal(newSecret()),
		createSecretBox(randomBytes(32)).seal(newSecret()),
		previousBox.seal(newSecret()),
	);
	const before = readConnections();
	configureKeys(current, previous);

	await expect(start()).rejects.toThrow(/connection\.password.*connection-1/);
	expect(serve).not.toHaveBeenCalled();
	expect(console.log).not.toHaveBeenCalled();
	expect(readConnections()).toEqual(before);
});
