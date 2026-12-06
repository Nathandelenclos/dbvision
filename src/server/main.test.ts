import { randomBytes } from "node:crypto";
import { serve } from "@hono/node-server";
import { hashPassword } from "better-auth/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSecretBox, type SealedSecret } from "./crypto/secret-box.ts";
import { type MetadataDatabase, openDatabase } from "./db/index.ts";
import {
	account,
	connection,
	execution,
	llmSettings,
	oauthClient,
	oauthConsent,
	user,
} from "./db/schema.ts";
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
		async openDatabaseForStartup(
			...args: Parameters<typeof db.openDatabaseForStartup>
		) {
			const database = await db.openDatabaseForStartup(...args);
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

it("starts and reports the history it cannot open, leaving it untouched", async () => {
	const current = randomBytes(32);
	const previous = randomBytes(32);
	const lost = createSecretBox(randomBytes(32)).seal(newSecret());
	seedConnections(createSecretBox(previous).seal(newSecret()));
	const db = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
	db.insert(execution)
		.values({
			id: "execution-1",
			createdAt: new Date(),
			userId: "owner",
			connectionId: "connection-0",
			origin: "sql-editor",
			operation: "execute",
			statement: lost,
			statementTruncated: false,
			pageDetailsOmitted: false,
			durationMs: 1,
			status: "ok",
		})
		.run();
	closeDatabases();
	configureKeys(current, previous);

	await start();

	expect(serve).toHaveBeenCalledOnce();
	expect(console.log).toHaveBeenCalledWith(
		"Left 1 unreadable history values untouched. They stay unreadable. The retention sweep removes old statements, and owners can delete unreadable conversations.",
	);
	const after = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
	expect(after.select().from(execution).all()[0]?.statement).toBe(lost);
});

it("purges old OAuth clients that never completed an authorization before listening", async () => {
	const db = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
	db.insert(user)
		.values({ id: "owner", name: "Owner", email: "owner@example.test" })
		.run();
	const old = new Date(Date.now() - 25 * 3_600_000);
	db.insert(oauthClient)
		.values(
			["abandoned", "authorized", "recent"].map((clientId) => ({
				id: clientId,
				clientId,
				redirectUris: [],
				createdAt: clientId === "recent" ? new Date() : old,
			})),
		)
		.run();
	db.insert(oauthConsent)
		.values({
			id: "consent",
			clientId: "authorized",
			userId: "owner",
			scopes: [],
			createdAt: old,
			updatedAt: old,
		})
		.run();
	closeDatabases();

	await start();

	expect(serve).toHaveBeenCalledOnce();
	const after = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
	expect(
		after
			.select({ clientId: oauthClient.clientId })
			.from(oauthClient)
			.orderBy(oauthClient.clientId)
			.all(),
	).toEqual([{ clientId: "authorized" }, { clientId: "recent" }]);
});

describe("demo mode", () => {
	const shop = {
		engine: "postgres" as const,
		host: "postgres",
		port: 5432,
		database: "shop",
		username: "dbvision_reader",
	};

	/** The metadata database a demo deployment prepares: one visitor and one connection. */
	async function seedDemo(...targets: Partial<typeof shop>[]) {
		const password = await hashPassword(newSecret());
		const db = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
		db.insert(user)
			.values({ id: "visitor", name: "Visitor", email: "visitor@example.test" })
			.run();
		db.insert(account)
			.values({
				id: "credential",
				accountId: "visitor",
				userId: "visitor",
				providerId: "credential",
				password,
			})
			.run();
		for (const [index, target] of targets.entries())
			db.insert(connection)
				.values({
					id: `connection-${index}`,
					userId: "visitor",
					name: `Shop ${index}`,
					...shop,
					...target,
				})
				.run();
		closeDatabases();
	}

	beforeEach(() => {
		vi.stubEnv("DBVISION_DEMO_MODE", "true");
		vi.stubEnv("DBVISION_ALLOW_SIGNUP", undefined);
	});

	it("starts on the prepared seed", async () => {
		await seedDemo({});

		await start();

		expect(serve).toHaveBeenCalledOnce();
	});

	it("says the instance is a demo", async () => {
		await seedDemo({});

		await start();

		expect(console.log).toHaveBeenCalledWith(
			JSON.stringify({ event: "demo-mode-enabled" }),
		);
	});

	it("sweeps nothing", async () => {
		await seedDemo({});
		const db = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
		db.insert(oauthClient)
			.values({
				id: "abandoned",
				clientId: "abandoned",
				redirectUris: [],
				createdAt: new Date(Date.now() - 25 * 3_600_000),
			})
			.run();
		closeDatabases();

		await start();

		const after = openDatabase(process.env.DBVISION_DATA_DIR ?? "");
		expect(after.select().from(oauthClient).all()).toHaveLength(1);
	});

	it("does not start without an email and password account", async () => {
		await seedDemo({});
		openDatabase(process.env.DBVISION_DATA_DIR ?? "")
			.delete(account)
			.run();
		closeDatabases();

		await expect(start()).rejects.toThrow("seeded email and password account");
		expect(serve).not.toHaveBeenCalled();
	});

	it("starts without opening disabled AI keys even when a previous master key is set", async () => {
		await seedDemo({});
		configureKeys(randomBytes(32), randomBytes(32));
		const unrelatedBox = createSecretBox(randomBytes(32));
		openDatabase(process.env.DBVISION_DATA_DIR ?? "")
			.insert(llmSettings)
			.values({
				userId: "visitor",
				provider: "openai",
				model: "test-model",
				apiKey: unrelatedBox.seal(newSecret()),
			})
			.run();
		closeDatabases();

		await start();
		expect(serve).toHaveBeenCalledOnce();
	});

	it.each([
		["an empty database", [], /exactly one seeded account, found 0/],
		[
			"a second connection",
			[{}, { host: "10.0.0.5" }],
			/exactly one seeded connection, found 2/,
		],
		[
			"a connection to another host",
			[{ host: "10.0.0.5" }],
			/seeded connection to reach postgres:\/\/dbvision_reader@postgres:5432\/shop/,
		],
	] as const)("does not start on %s", async (_seed, targets, problem) => {
		if (targets.length > 0) await seedDemo(...targets);

		await expect(start()).rejects.toThrow(problem);
		expect(serve).not.toHaveBeenCalled();
	});

	it("does not start with sign-up left open", async () => {
		await seedDemo({});
		vi.stubEnv("DBVISION_ALLOW_SIGNUP", "true");

		await expect(start()).rejects.toThrow(/DBVISION_ALLOW_SIGNUP/);
		expect(serve).not.toHaveBeenCalled();
	});

	it("does not start on a setting it cannot read as demo or not", async () => {
		vi.stubEnv("DBVISION_DEMO_MODE", "yes");

		await expect(start()).rejects.toThrow(
			"DBVISION_DEMO_MODE must be true or false.",
		);
		expect(serve).not.toHaveBeenCalled();
	});
});
