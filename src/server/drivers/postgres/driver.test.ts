import { describe, expect, it } from "vitest";
import { createPostgresDriver } from "./driver.ts";

// Nothing listens on port 1: the connection is refused at once, without a database.
const unreachable = {
	host: "127.0.0.1",
	port: 1,
	database: "shop",
	user: "dbvision",
	password: "unused",
};

describe("createPostgresDriver", () => {
	it("closes without having connected", async () => {
		const driver = createPostgresDriver(unreachable);

		await expect(driver.close()).resolves.toBeUndefined();
	});

	it("reports a refused connection with the connection code", async () => {
		const driver = createPostgresDriver(unreachable);

		await expect(driver.test()).rejects.toMatchObject({
			name: "DriverError",
			code: "connection",
		});
		await expect(driver.introspect()).rejects.toMatchObject({
			code: "connection",
		});
		await expect(
			driver.readPage(
				{ schema: "public", name: "orders" },
				{ limit: 1, offset: 0 },
			),
		).rejects.toMatchObject({ code: "connection" });
		await expect(
			driver.execute("SELECT 1", { maxRows: 1, timeoutMs: 1000 }),
		).rejects.toMatchObject({ code: "connection" });
		await driver.close();
	});

	it("opens a new pool when used after close", async () => {
		const driver = createPostgresDriver(unreachable);
		await driver.close();

		await expect(driver.test()).rejects.toMatchObject({ code: "connection" });
		await driver.close();
	});

	it.each([
		{ maxRows: 0, timeoutMs: 1000 },
		{ maxRows: 1.5, timeoutMs: 1000 },
		{ maxRows: 2_147_483_647, timeoutMs: 1000 },
		{ maxRows: 10, timeoutMs: 0 },
		{ maxRows: 10, timeoutMs: Number.POSITIVE_INFINITY },
		{ maxRows: 10, timeoutMs: 2_147_483_648 },
	])("refuses execute options %o before connecting", async (options) => {
		const driver = createPostgresDriver(unreachable);

		await expect(driver.execute("SELECT 1", options)).rejects.toBeInstanceOf(
			RangeError,
		);
		await driver.close();
	});

	it.each([
		{ limit: 0, offset: 0 },
		{ limit: 1.5, offset: 0 },
		{ limit: 10, offset: -1 },
	])("refuses page %o before connecting", async (page) => {
		const driver = createPostgresDriver(unreachable);

		await expect(
			driver.readPage({ schema: "public", name: "orders" }, page),
		).rejects.toBeInstanceOf(RangeError);
		await driver.close();
	});
});
