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
	it.each([
		[{}, "30000"],
		[{ timeoutMs: 2000 }, "2000"],
	])(
		"sets PostgreSQL's statement timeout for a page with options %j",
		async (options, timeout) => {
			const query = vi.fn(async () => ({ fields: [], rows: [] }));
			using connect = vi
				.spyOn(pg.Pool.prototype, "connect")
				.mockImplementation(async () => ({ query, release: vi.fn() }));
			const driver = createPostgresDriver(unreachable);
			try {
				await driver.readPage(
					{ schema: "public", name: "orders" },
					{
						limit: 100,
						offset: 0,
						...options,
					},
				);
				expect(connect).toHaveBeenCalledOnce();
				expect(query).toHaveBeenNthCalledWith(
					2,
					expect.stringContaining("statement_timeout"),
					[timeout],
				);
			} finally {
				await driver.close();
			}
		},
	);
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

	it("destroys a checked-out probe on close, even if its query never answers", async () => {
		const pending = Promise.withResolvers<never>();
		const started = Promise.withResolvers<void>();
		const released = Promise.withResolvers<void>();
		const release = vi.fn(() => released.resolve());
		const client = {
			query: () => {
				started.resolve();
				return pending.promise;
			},
			release,
		};
		using connect = vi
			.spyOn(pg.Pool.prototype, "connect")
			.mockImplementation(() => Promise.resolve(client));
		using end = vi
			.spyOn(pg.Pool.prototype, "end")
			.mockImplementation(() => released.promise);
		const driver = createPostgresDriver(unreachable);
		const probing = driver.test();
		await started.promise;
		const closing = driver.close();
		expect(release).toHaveBeenCalledExactlyOnceWith(true);
		await closing;
		expect(connect).toHaveBeenCalledOnce();
		expect(end).toHaveBeenCalledOnce();
		pending.reject(new Error("connection closed"));
		await expect(probing).rejects.toMatchObject({ name: "DriverError" });
		expect(release).toHaveBeenCalledTimes(1);
	});
	it("discards a probe client acquired after close without running the query", async () => {
		const client = { query: vi.fn(), release: vi.fn() };
		const acquiring = Promise.withResolvers<typeof client>();
		using connect = vi
			.spyOn(pg.Pool.prototype, "connect")
			.mockImplementation(() => acquiring.promise);
		const driver = createPostgresDriver(unreachable);
		const probe = driver.test();
		expect(connect).toHaveBeenCalledOnce();
		await driver.close();
		acquiring.resolve(client);
		await expect(probe).rejects.toMatchObject({ code: "connection" });
		expect(client.release).toHaveBeenCalledExactlyOnceWith(true);
		expect(client.query).not.toHaveBeenCalled();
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

it.each(["cursor", "direct"] as const)(
	"maps a %s statement position to the original multiline SQL",
	async (mode) => {
		const sql = "SELECT\n  '😀' + missing";
		const error = new pg.DatabaseError("private diagnostic", 0, "error");
		error.code = mode === "direct" ? "42601" : "42703";
		const query = vi.fn(async (statement: string | { text: string }) => {
			if (typeof statement === "string") return;
			const cursor = statement.text.startsWith("DECLARE ");
			if (cursor && mode === "direct") {
				const unsupported = new pg.DatabaseError("cannot declare", 0, "error");
				unsupported.code = "42601";
				throw unsupported;
			}
			const before = statement.text.slice(0, statement.text.indexOf("missing"));
			error.position = String(Array.from(before).length + 1);
			throw error;
		});
		const client = { query, release: vi.fn() };
		using _connect = vi
			.spyOn(pg.Pool.prototype, "connect")
			.mockImplementation(() => Promise.resolve(client));
		const driver = createPostgresDriver(unreachable);

		try {
			await expect(
				driver.execute(sql, { maxRows: 10, timeoutMs: 1000 }),
			).rejects.toMatchObject({
				code: "syntax",
				position: { line: 2, column: 10 },
				cause: error,
			});
		} finally {
			await driver.close();
		}
	},
);
