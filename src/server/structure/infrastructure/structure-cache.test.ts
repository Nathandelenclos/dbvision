import { expect, it, vi } from "vitest";
import type { DatabaseStructure } from "../../target-databases/domain/port.ts";
import { stubDriver } from "../../testing/stub-driver.ts";
import { createStructureCache } from "./structure-cache.ts";

const shop = { userId: "owner", connectionId: "shop" };
const catalog: DatabaseStructure = {
	schemas: [{ name: "public", tables: [] }],
};

function setup() {
	const introspect = vi.fn(async () => catalog);
	const driver = { ...stubDriver(), introspect };
	const open = vi.fn(async ({ userId }: { userId: string }) =>
		userId === shop.userId ? driver : undefined,
	);
	return { open, introspect, driver, cache: createStructureCache(open) };
}

it("shares an in-flight introspection and checks ownership even on a hit", async () => {
	const { cache, open, introspect } = setup();
	const pending = Promise.withResolvers<DatabaseStructure>();
	introspect.mockReturnValueOnce(pending.promise);
	const first = cache.getStructure(shop);
	const second = cache.getStructure(shop);
	await expect(
		cache.getStructure({ ...shop, userId: "another-user" }),
	).resolves.toBeUndefined();
	expect(introspect).toHaveBeenCalledOnce();
	expect(open).toHaveBeenCalledWith({ ...shop, origin: "explorer" });

	pending.resolve(catalog);
	await expect(Promise.all([first, second])).resolves.toEqual([
		catalog,
		catalog,
	]);
	await expect(cache.getStructure(shop)).resolves.toBe(catalog);
	expect(introspect).toHaveBeenCalledOnce();

	open.mockResolvedValueOnce(undefined);
	await expect(cache.getStructure(shop)).resolves.toBeUndefined();
});

it("drops a failure so the next request can retry", async () => {
	const { cache, introspect } = setup();
	const failure = new Error("Introspection failed");
	introspect.mockRejectedValueOnce(failure);

	await expect(cache.getStructure(shop)).rejects.toBe(failure);
	await expect(cache.getStructure(shop)).resolves.toBe(catalog);
	expect(introspect).toHaveBeenCalledTimes(2);
});

it("evicts only the requested connection and preserves its replacement if an old request fails", async () => {
	const { cache, introspect } = setup();
	const archive = { ...shop, connectionId: "archive" };
	await cache.getStructure(archive);
	const pending = Promise.withResolvers<DatabaseStructure>();
	introspect.mockReturnValueOnce(pending.promise);
	const old = cache.getStructure(shop);
	await Promise.resolve();

	cache.evict(shop);
	const fresh = cache.getStructure(shop);
	const failure = new Error("Old introspection failed");
	pending.reject(failure);
	await expect(old).rejects.toBe(failure);
	await expect(fresh).resolves.toBe(catalog);
	await expect(cache.getStructure(shop)).resolves.toBe(catalog);
	await expect(cache.getStructure(archive)).resolves.toBe(catalog);
	expect(introspect).toHaveBeenCalledTimes(3);
});

it("reopens a driver if its connection was evicted while opening", async () => {
	const { cache, open, introspect } = setup();
	const oldDriver = { ...stubDriver(), introspect };
	const pending = Promise.withResolvers<typeof oldDriver>();
	open.mockReturnValueOnce(pending.promise);
	const read = cache.getStructure(shop);
	cache.evict(shop);
	open.mockResolvedValueOnce(undefined);
	pending.resolve(oldDriver);

	await expect(read).resolves.toBeUndefined();
	expect(introspect).not.toHaveBeenCalled();
});

it("hands out the driver with its catalog and retries if the connection is evicted meanwhile", async () => {
	const { cache, open, introspect, driver } = setup();
	await expect(cache.getStructureWithDriver(shop)).resolves.toEqual({
		structure: catalog,
		driver,
	});
	await expect(
		cache.getStructureWithDriver({ ...shop, userId: "another-user" }),
	).resolves.toBeUndefined();

	cache.evict(shop);
	const replacement = { ...catalog, schemas: [] };
	const pending = Promise.withResolvers<DatabaseStructure>();
	introspect.mockReturnValueOnce(pending.promise);
	introspect.mockResolvedValueOnce(replacement);
	const read = cache.getStructureWithDriver(shop);
	await vi.waitFor(() => expect(introspect).toHaveBeenCalledTimes(2));
	cache.evict(shop);
	pending.resolve(catalog);

	await expect(read).resolves.toEqual({ structure: replacement, driver });
	expect(open).toHaveBeenCalledTimes(4);
});

it("keeps at most 100 catalog entries and evicts the least recently used", async () => {
	const { cache, introspect } = setup();
	for (let index = 0; index < 100; index++) {
		await cache.getStructure({ ...shop, connectionId: String(index) });
	}
	await cache.getStructure({ ...shop, connectionId: "0" });
	await cache.getStructure(shop);
	await cache.getStructure({ ...shop, connectionId: "0" });
	expect(introspect).toHaveBeenCalledTimes(101);

	await cache.getStructure({ ...shop, connectionId: "1" });
	expect(introspect).toHaveBeenCalledTimes(102);
});
