import pg from "pg";
import { describe, expect, it, vi } from "vitest";
import type { ServerConnectionSettings, SslMode } from "../../domain/port.ts";
import { createPostgresDriver } from "./driver.ts";

// Nothing listens on port 1: the connection is refused at once, without a database.
const unreachable: ServerConnectionSettings<"postgres"> = {
	engine: "postgres",
	host: "127.0.0.1",
	port: 1,
	database: "shop",
	user: "dbvision",
	password: "unused",
	ssl: "disable",
};

describe("createPostgresDriver", () => {
	it.each<[SslMode, pg.PoolConfig["ssl"]]>([
		["disable", false],
		["require", { rejectUnauthorized: false }],
		["verify-full", true],
	])("passes the TLS options for %s to PostgreSQL", async (ssl, expected) => {
		using pool = vi.spyOn(pg, "Pool");
		const driver = createPostgresDriver({ ...unreachable, ssl });
		try {
			await expect(driver.test()).rejects.toMatchObject({ code: "connection" });
			expect(pool).toHaveBeenCalledWith(
				expect.objectContaining({
					ssl: expected,
					password: unreachable.password,
				}),
			);
		} finally {
			await driver.close();
		}
	});

	it("never falls back to the environment password when none is set", async () => {
		vi.stubEnv("PGPASSWORD", "from-environment");
		using pool = vi.spyOn(pg, "Pool");
		const driver = createPostgresDriver({ ...unreachable, password: null });
		try {
			await expect(driver.test()).rejects.toMatchObject({ code: "connection" });
			const { password } = pool.mock.calls[0]?.[0] ?? {};
			expect(typeof password).toBe("function");
			expect(await (password as () => string | Promise<string>)()).toBe("");
		} finally {
			await driver.close();
			vi.unstubAllEnvs();
		}
	});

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
