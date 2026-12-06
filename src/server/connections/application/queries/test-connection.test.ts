import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createSecretBox } from "../../../crypto/secret-box.ts";
import { everyFeature } from "../../../demo/application/index.ts";
import {
	type DatabaseDriver,
	DriverError,
} from "../../../target-databases/domain/port.ts";
import { stubDriver, stubDriverFactory } from "../../../testing/stub-driver.ts";
import {
	type ConnectionTarget,
	InvalidConnectionError,
} from "../../domain/connection.ts";
import type { StoredConnection } from "../../domain/connection-repository.ts";
import { testConnection, testSavedConnection } from "./test-connection.ts";

const shop = {
	engine: "postgres",
	host: "db.internal",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "require",
} as const;

const password = randomBytes(8).toString("hex");
const secretBox = createSecretBox(randomBytes(32));

/** Ada's saved connection "shop", and drivers whose test behaves as given. */
function start(
	test?: DatabaseDriver["test"],
	target: ConnectionTarget = shop,
	plaintext: string | null = password,
) {
	const stored: StoredConnection = {
		connection: {
			id: "shop",
			userId: "ada",
			name: "Shop",
			aiDataMode: "schema",
			target,
		},
		password: plaintext === null ? null : secretBox.seal(plaintext),
	};
	const { createDriver, drivers } = stubDriverFactory(test);
	const openSecret = vi.fn(secretBox.open);
	return {
		deps: {
			probeDriver: (driver: DatabaseDriver) => driver.test(),
			connections: {
				find: async (userId: string, id: string) =>
					userId === "ada" && id === "shop" ? stored : undefined,
			},
			openSecret,
			createDriver,
			supportedEngines: () => ["postgres", "sqlite"] as const,
			requireFeature: everyFeature,
		},
		createDriver,
		openSecret,
		drivers,
	};
}

describe("testing connection settings", () => {
	it("reports success and closes the driver it opened", async () => {
		const { deps, createDriver, drivers } = start();

		const result = await testConnection(deps, { ...shop, password });

		expect(result).toEqual({ ok: true });
		expect(createDriver).toHaveBeenCalledExactlyOnceWith({ ...shop, password });
		expect(drivers[0]?.test).toHaveBeenCalledOnce();
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it("tests without a password or SSL when none is given", async () => {
		const { deps, createDriver } = start();
		const { ssl: _, ...withoutSsl } = shop;

		await testConnection(deps, withoutSsl);

		expect(createDriver).toHaveBeenCalledWith({
			...shop,
			ssl: "disable",
			password: null,
		});
	});

	it("tests a SQLite file without the password it was given", async () => {
		const { deps, createDriver } = start();

		await testConnection(deps, {
			engine: "sqlite",
			file: "notes.db",
			password,
		});

		expect(createDriver).toHaveBeenCalledWith({
			engine: "sqlite",
			file: "notes.db",
		});
	});

	it.each([
		["connection", "Could not connect to the database."],
		["auth", "Database authentication failed."],
		["timeout", "The database request timed out."],
		["syntax", "The database rejected the statement."],
		["permission", "The database denied permission."],
		["read-only", "The database connection is read-only."],
		["other", "The database operation failed."],
	] as const)(
		"returns a safe message for a %s failure and closes the driver",
		async (code, message) => {
			const { deps, drivers } = start(async () => {
				throw new DriverError(code, "the engine said no", {
					position: { line: 1 },
				});
			});

			const result = await testConnection(deps, shop);

			expect(result).toEqual({
				ok: false,
				error: { code, message },
			});
			expect(drivers[0]?.close).toHaveBeenCalledOnce();
		},
	);

	it("lets an error that is not from the database through as a failure of DBVision, and closes the driver", async () => {
		const bug = new TypeError(`cannot connect with ${password}`);
		const { deps, drivers } = start(async () => {
			throw bug;
		});

		await expect(testConnection(deps, { ...shop, password })).rejects.toBe(bug);
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it("answers without waiting for a driver that never finishes closing", async () => {
		const { deps, createDriver } = start();
		createDriver.mockImplementationOnce(() => {
			const driver = stubDriver();
			driver.close.mockReturnValue(new Promise(() => {}));
			return driver;
		});

		expect(await testConnection(deps, shop)).toEqual({ ok: true });
	});

	it("reports the test result even when the driver fails to close", async () => {
		const { deps, createDriver } = start();
		createDriver.mockImplementationOnce(() => {
			const driver = stubDriver();
			driver.close.mockRejectedValue(new Error("socket hang up"));
			return driver;
		});

		expect(await testConnection(deps, shop)).toEqual({ ok: true });
	});

	it("refuses an engine that has no driver and opens nothing", async () => {
		const { deps, createDriver } = start();

		await expect(
			testConnection(deps, { ...shop, engine: "mysql" }),
		).rejects.toThrow(InvalidConnectionError);
		expect(createDriver).not.toHaveBeenCalled();
	});

	it("refuses settings its engine cannot work with", async () => {
		const { deps, createDriver } = start();

		await expect(testConnection(deps, { engine: "postgres" })).rejects.toThrow(
			InvalidConnectionError,
		);
		expect(createDriver).not.toHaveBeenCalled();
	});
});

describe("testing a saved connection", () => {
	it("uses the stored password when none is given", async () => {
		const { deps, createDriver, drivers } = start();

		const result = await testSavedConnection(deps, {
			userId: "ada",
			id: "shop",
		});

		expect(result).toEqual({ ok: true });
		expect(createDriver).toHaveBeenCalledExactlyOnceWith({ ...shop, password });
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it("tests the saved fields with the given ones changed", async () => {
		const { deps, createDriver } = start();

		await testSavedConnection(deps, {
			userId: "ada",
			id: "shop",
			database: "archive",
			ssl: "verify-full",
		});

		expect(createDriver).toHaveBeenCalledWith({
			...shop,
			database: "archive",
			ssl: "verify-full",
			password,
		});
	});

	it("uses the given password without unsealing the stored one", async () => {
		const { deps, createDriver, openSecret } = start();
		const typed = randomBytes(8).toString("hex");

		await testSavedConnection(deps, {
			userId: "ada",
			id: "shop",
			password: typed,
		});

		expect(createDriver).toHaveBeenCalledWith({ ...shop, password: typed });
		expect(openSecret).not.toHaveBeenCalled();
	});

	it("tests without a password when null is given", async () => {
		const { deps, createDriver, openSecret } = start();

		await testSavedConnection(deps, {
			userId: "ada",
			id: "shop",
			password: null,
		});

		expect(createDriver).toHaveBeenCalledWith({ ...shop, password: null });
		expect(openSecret).not.toHaveBeenCalled();
	});

	it("tests without a password when none is stored", async () => {
		const { deps, createDriver } = start(undefined, shop, null);

		await testSavedConnection(deps, { userId: "ada", id: "shop" });

		expect(createDriver).toHaveBeenCalledWith({ ...shop, password: null });
	});

	it("tests a connection moved to SQLite with its file alone, stored password left sealed", async () => {
		const { deps, createDriver, openSecret } = start();

		await testSavedConnection(deps, {
			userId: "ada",
			id: "shop",
			engine: "sqlite",
			file: "shop.db",
			password: null,
		});

		expect(createDriver).toHaveBeenCalledWith({
			engine: "sqlite",
			file: "shop.db",
		});
		expect(openSecret).not.toHaveBeenCalled();
	});

	it("returns the engine's failure without the stored password", async () => {
		const { deps } = start(async () => {
			throw new DriverError("auth", "password authentication failed");
		});

		const result = await testSavedConnection(deps, {
			userId: "ada",
			id: "shop",
		});

		expect(result).toEqual({
			ok: false,
			error: { code: "auth", message: "Database authentication failed." },
		});
		expect(JSON.stringify(result)).not.toContain(password);
	});

	it.each([
		["another user's connection", { userId: "grace", id: "shop" }],
		["a connection that does not exist", { userId: "ada", id: "missing" }],
	])(
		"finds nothing for %s, unseals nothing and opens nothing",
		async (_, query) => {
			const { deps, createDriver, openSecret } = start();

			expect(await testSavedConnection(deps, query)).toBeUndefined();
			expect(openSecret).not.toHaveBeenCalled();
			expect(createDriver).not.toHaveBeenCalled();
		},
	);

	it("refuses a change to an engine that has no driver and opens nothing", async () => {
		const { deps, createDriver, openSecret } = start();

		await expect(
			testSavedConnection(deps, { userId: "ada", id: "shop", engine: "mssql" }),
		).rejects.toThrow(InvalidConnectionError);
		expect(openSecret).not.toHaveBeenCalled();
		expect(createDriver).not.toHaveBeenCalled();
	});
});
