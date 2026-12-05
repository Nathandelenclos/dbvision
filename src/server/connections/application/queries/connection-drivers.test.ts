import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createSecretBox } from "../../../crypto/secret-box.ts";
import { stubDriverFactory } from "../../../testing/stub-driver.ts";
import type { ConnectionTarget } from "../../domain/connection.ts";
import type {
	StoredConnection,
	StoredConnections,
} from "../../domain/connection-repository.ts";
import { createConnectionDrivers } from "./connection-drivers.ts";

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

/** Ada's saved connections in memory, passwords sealed as the metadata database holds them. */
function start(
	decorate: Parameters<typeof createConnectionDrivers>[1] = (driver) => driver,
) {
	const saved = new Map<string, StoredConnection>();
	const connections: StoredConnections = {
		find: vi.fn(async (userId, id) => {
			const stored = saved.get(id);
			return stored?.connection.userId === userId ? stored : undefined;
		}),
	};
	const openSecret = vi.fn(secretBox.open);
	const { createDriver, drivers } = stubDriverFactory();
	return {
		save(id: string, target: ConnectionTarget, plaintext: string | null) {
			saved.set(id, {
				connection: {
					id,
					userId: "ada",
					name: id,
					aiDataMode: "schema",
					target,
				},
				password: plaintext === null ? null : secretBox.seal(plaintext),
			});
		},
		forget: (id: string) => saved.delete(id),
		connections,
		openSecret,
		createDriver,
		created: drivers,
		drivers: createConnectionDrivers(
			{ connections, openSecret, createDriver },
			decorate,
		),
	};
}

function shopOf(userId: string) {
	return { userId, connectionId: "shop", origin: "explorer" } as const;
}

describe("opening the driver of a saved connection", () => {
	it("builds it from the connection and its unsealed password", async () => {
		const { save, drivers, createDriver, created } = start();
		save("shop", shop, password);

		const driver = await drivers.open(shopOf("ada"));

		expect(driver).toBe(created[0]);
		expect(createDriver).toHaveBeenCalledExactlyOnceWith({ ...shop, password });
	});

	it("builds a driver without a password when none is stored", async () => {
		const { save, drivers, createDriver, openSecret } = start();
		save("shop", shop, null);

		await drivers.open(shopOf("ada"));

		expect(createDriver).toHaveBeenCalledWith({ ...shop, password: null });
		expect(openSecret).not.toHaveBeenCalled();
	});

	it("builds a SQLite driver from the file alone", async () => {
		const { save, drivers, createDriver } = start();
		save("notes", { engine: "sqlite", file: "notes.db" }, null);

		await drivers.open({ ...shopOf("ada"), connectionId: "notes" });

		expect(createDriver).toHaveBeenCalledWith({
			engine: "sqlite",
			file: "notes.db",
		});
	});

	it("returns the same driver every time, built and unsealed once", async () => {
		const { save, drivers, createDriver, openSecret } = start();
		save("shop", shop, password);

		const first = await drivers.open(shopOf("ada"));
		const second = await drivers.open({ ...shopOf("ada"), origin: "mcp" });

		expect(second).toBe(first);
		expect(createDriver).toHaveBeenCalledOnce();
		expect(openSecret).toHaveBeenCalledOnce();
	});

	it("binds each wrapper's origin to the current call while reusing one underlying driver", async () => {
		const decorate = vi.fn<Parameters<typeof createConnectionDrivers>[1]>(
			(driver) => ({ ...driver }),
		);
		const { save, drivers, created } = start(decorate);
		save("shop", shop, null);
		const explorer = shopOf("ada");
		const mcp = {
			...explorer,
			origin: "mcp",
			clientId: "data-client",
		} as const;

		const first = await drivers.open(explorer);
		const second = await drivers.open(mcp);

		expect(second).not.toBe(first);
		expect(decorate.mock.calls).toEqual([
			[created[0], explorer],
			[created[0], mcp],
		]);
	});

	it("shares one driver between requests that arrive together", async () => {
		const { save, drivers, createDriver } = start();
		save("shop", shop, password);

		const [first, second] = await Promise.all([
			drivers.open(shopOf("ada")),
			drivers.open(shopOf("ada")),
		]);

		expect(second).toBe(first);
		expect(createDriver).toHaveBeenCalledOnce();
	});

	it("keeps one driver per connection", async () => {
		const { save, drivers } = start();
		save("shop", shop, password);
		save("replica", { ...shop, host: "replica.internal" }, password);

		const first = await drivers.open(shopOf("ada"));
		const second = await drivers.open({
			...shopOf("ada"),
			connectionId: "replica",
		});

		expect(second).not.toBe(first);
	});

	it("gives nothing for another user's connection, even once it is cached", async () => {
		const { save, drivers, createDriver, openSecret } = start();
		save("shop", shop, password);

		expect(await drivers.open(shopOf("grace"))).toBeUndefined();
		expect(createDriver).not.toHaveBeenCalled();
		expect(openSecret).not.toHaveBeenCalled();

		await drivers.open(shopOf("ada"));

		expect(await drivers.open(shopOf("grace"))).toBeUndefined();
	});

	it("gives nothing for a connection that does not exist", async () => {
		const { drivers, createDriver } = start();

		expect(await drivers.open(shopOf("ada"))).toBeUndefined();
		expect(createDriver).not.toHaveBeenCalled();
	});

	it("gives nothing once the connection is gone, even if its driver was cached", async () => {
		const { save, forget, drivers } = start();
		save("shop", shop, password);
		await drivers.open(shopOf("ada"));

		forget("shop");

		expect(await drivers.open(shopOf("ada"))).toBeUndefined();
	});
});

describe("evicting the driver of a connection", () => {
	it("closes it and builds a new one from the connection as it is now", async () => {
		const { save, drivers, createDriver, created } = start();
		save("shop", shop, password);
		const before = await drivers.open(shopOf("ada"));
		const replacement = randomBytes(8).toString("hex");
		save("shop", { ...shop, host: "replica.internal" }, replacement);

		drivers.evict("ada", "shop");
		const after = await drivers.open(shopOf("ada"));

		expect(created[0]?.close).toHaveBeenCalledOnce();
		expect(after).not.toBe(before);
		expect(createDriver).toHaveBeenLastCalledWith({
			...shop,
			host: "replica.internal",
			password: replacement,
		});
		expect(created[1]?.close).not.toHaveBeenCalled();
	});

	it("leaves the drivers of other connections open", async () => {
		const { save, drivers, created } = start();
		save("shop", shop, password);
		save("replica", { ...shop, host: "replica.internal" }, password);
		const kept = await drivers.open(shopOf("ada"));
		await drivers.open({ ...shopOf("ada"), connectionId: "replica" });

		drivers.evict("ada", "replica");

		expect(created[0]?.close).not.toHaveBeenCalled();
		expect(await drivers.open(shopOf("ada"))).toBe(kept);
	});

	it("does nothing for a connection that has no driver", () => {
		const { drivers } = start();

		expect(() => drivers.evict("ada", "shop")).not.toThrow();
	});

	it("does not wait for the driver to close, nor fail when it cannot", async () => {
		const { save, drivers, created } = start();
		save("shop", shop, password);
		await drivers.open(shopOf("ada"));
		created[0]?.close.mockRejectedValue(new Error("socket hang up"));

		drivers.evict("ada", "shop");

		expect(created[0]?.close).toHaveBeenCalledOnce();
		expect(await drivers.open(shopOf("ada"))).toBe(created[1]);
	});

	it("reads the connection again when it changed while it was being read", async () => {
		const { save, connections, drivers, createDriver } = start();
		save("shop", shop, password);
		const old = await connections.find("ada", "shop");
		// The first read answers late, with the connection as it was before the update.
		const lateRead = Promise.withResolvers<StoredConnection | undefined>();
		vi.mocked(connections.find).mockReturnValueOnce(lateRead.promise);
		const opening = drivers.open(shopOf("ada"));

		save("shop", { ...shop, host: "replica.internal" }, password);
		drivers.evict("ada", "shop");
		lateRead.resolve(old);
		await opening;

		expect(createDriver).toHaveBeenCalledExactlyOnceWith({
			...shop,
			host: "replica.internal",
			password,
		});
	});
});
