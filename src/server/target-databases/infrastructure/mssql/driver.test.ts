import { EventEmitter } from "node:events";
import sql from "mssql";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerConnectionSettings } from "../../domain/port.ts";
import { createMssqlDriver, poolConfig } from "./driver.ts";
import { toDriverError } from "./errors.ts";

const settings = {
	engine: "mssql",
	host: "sql.example",
	port: 1433,
	database: "shop",
	user: "reader",
	password: null,
	ssl: "verify-full",
} satisfies ServerConnectionSettings<"mssql">;

function fakePool(refused = false) {
	const guard = vi.fn().mockResolvedValue({
		recordset: refused
			? [
					{
						scope: "object",
						securable: "[dbo].[shop]",
						permission: "UPDATE",
						subentity: "label",
					},
				]
			: [],
	});
	const close = vi
		.spyOn(sql.ConnectionPool.prototype, "close")
		.mockResolvedValue(undefined);
	const connect = vi
		.spyOn(sql.ConnectionPool.prototype, "connect")
		.mockImplementation(async function (this: sql.ConnectionPool) {
			return this;
		});
	const requests = vi
		.spyOn(sql.ConnectionPool.prototype, "request")
		.mockImplementation(function (this: sql.ConnectionPool) {
			const request = new sql.Request(this);
			vi.spyOn(request, "batch").mockImplementation(guard);
			return request;
		});
	return { guard, close, connect, requests };
}

afterEach(() => vi.restoreAllMocks());

describe("SQL Server driver", () => {
	it("keeps the first server login error number through a Tedious connection failure", () => {
		const connection = new EventEmitter();
		const config = poolConfig(settings);
		config.beforeConnect?.(
			connection as Parameters<NonNullable<sql.config["beforeConnect"]>>[0],
		);
		connection.emit("errorMessage", { number: 4060, lineNumber: 0 });
		connection.emit("errorMessage", { number: 18456, lineNumber: 0 });
		const original = Object.assign(new Error("Cannot open database"), {
			code: "ELOGIN",
		});
		connection.emit("connect", original);
		expect(toDriverError(new sql.ConnectionError(original))).toMatchObject({
			code: "connection",
		});
		expect(original).toMatchObject({ number: 4060 });
		expect(connection.listenerCount("errorMessage")).toBe(0);
	});

	it.each([
		["disable", false, false],
		["require", true, true],
		["verify-full", true, false],
	] as const)(
		"maps %s TLS and pins system messages to English",
		(ssl, encrypt, trustServerCertificate) => {
			expect(poolConfig({ ...settings, ssl })).toMatchObject({
				server: settings.host,
				port: settings.port,
				database: settings.database,
				user: settings.user,
				options: { encrypt, trustServerCertificate, language: "us_english" },
			});
		},
	);

	it("connects lazily, shares an in-flight check and probes again on test", async () => {
		const { guard, connect, close } = fakePool();
		const driver = createMssqlDriver(settings);
		expect(connect).not.toHaveBeenCalled();
		await Promise.all([driver.test(), driver.test()]);
		expect(connect).toHaveBeenCalledOnce();
		expect(guard).toHaveBeenCalledOnce();
		await driver.test();
		expect(guard).toHaveBeenCalledTimes(2);
		await driver.close();
		expect(close).toHaveBeenCalledOnce();
		await driver.test();
		expect(connect).toHaveBeenCalledTimes(2);
		expect(connect.mock.contexts[0]).not.toBe(connect.mock.contexts[1]);
		expect(guard).toHaveBeenCalledTimes(3);
	});

	it("caches a refusal across operations and checks again after 60 seconds", async () => {
		const { guard } = fakePool(true);
		const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
		const driver = createMssqlDriver(settings);
		const refusal = {
			code: "permission",
			message: expect.stringContaining("UPDATE on object [dbo].[shop].label"),
		};
		await expect(driver.test()).rejects.toMatchObject(refusal);
		clock.mockReturnValue(69_999);
		await expect(driver.introspect()).rejects.toMatchObject(refusal);
		await expect(
			driver.execute("SELECT 1", { maxRows: 10, timeoutMs: 100 }),
		).rejects.toMatchObject(refusal);
		expect(guard).toHaveBeenCalledOnce();
		clock.mockReturnValue(70_000);
		await expect(
			driver.readPage({ schema: "dbo", name: "shop" }, { limit: 1, offset: 0 }),
		).rejects.toMatchObject(refusal);
		expect(guard).toHaveBeenCalledTimes(2);
		await driver.close();
	});

	it("retries inspection after a catalog request fails", async () => {
		const { guard } = fakePool();
		guard.mockRejectedValueOnce(new sql.RequestError("Timed out", "ETIMEOUT"));
		const driver = createMssqlDriver(settings);
		await expect(driver.test()).rejects.toMatchObject({ code: "timeout" });
		await expect(driver.test()).resolves.toBeUndefined();
		expect(guard).toHaveBeenCalledTimes(2);
		await driver.close();
	});

	it("reopens after a connection failure", async () => {
		const { connect } = fakePool();
		connect.mockRejectedValueOnce(
			new sql.ConnectionError("No socket", "ESOCKET"),
		);
		const driver = createMssqlDriver(settings);
		await expect(driver.test()).rejects.toMatchObject({ code: "connection" });
		await driver.test();
		expect(connect).toHaveBeenCalledTimes(2);
		expect(connect.mock.contexts[0]).not.toBe(connect.mock.contexts[1]);
		await driver.close();
	});

	it("pages with bound values and the key the catalog reports", async () => {
		const { requests, guard } = fakePool();
		const catalog = { recordset: [{ name: "id", type: "int", keyOrdinal: 1 }] };
		const query = vi.fn().mockResolvedValue(catalog);
		const rows = Object.assign([[1], [2]], {
			columns: [{ name: "id", type: sql.Int }],
		});
		query
			.mockResolvedValueOnce(catalog)
			.mockResolvedValueOnce({ recordset: rows })
			.mockResolvedValueOnce(catalog)
			.mockResolvedValueOnce({ recordset: rows });
		requests.mockImplementation(function (this: sql.ConnectionPool) {
			const request = new sql.Request(this);
			vi.spyOn(request, "batch").mockImplementation(guard);
			vi.spyOn(request, "query").mockImplementation((text) =>
				query(text, request.parameters),
			);
			return request;
		});
		const driver = createMssqlDriver(settings);
		const table = { schema: "dbo", name: "shop" };
		await expect(
			driver.readPage(table, { limit: 1, offset: 0 }),
		).resolves.toEqual({
			columns: [{ name: "id", type: "int", kind: "number" }],
			rows: [[1]],
			truncated: true,
		});
		await driver.readPage(table, {
			limit: 1,
			offset: 1,
			orderBy: [{ column: "id", direction: "desc" }],
		});
		expect(query.mock.calls).toEqual([
			[
				expect.stringContaining("OBJECT_ID(@table)"),
				{ table: expect.objectContaining({ value: "[dbo].[shop]" }) },
			],
			[
				expect.stringContaining("ORDER BY [source].[id] ASC"),
				expect.objectContaining({
					count: expect.objectContaining({ value: 2 }),
				}),
			],
			[
				expect.stringContaining("OBJECT_ID(@table)"),
				{ table: expect.objectContaining({ value: "[dbo].[shop]" }) },
			],
			[
				expect.stringContaining("ORDER BY [source].[id] DESC"),
				expect.objectContaining({
					offset: expect.objectContaining({ value: 1 }),
				}),
			],
		]);
		expect(guard).toHaveBeenCalledTimes(1);
		await driver.close();
	});

	it("asks the server for exact numbers and keeps their declared type", async () => {
		const { requests, guard } = fakePool();
		const query = vi
			.fn()
			.mockResolvedValueOnce({
				recordset: [
					{ name: "id", type: "int", keyOrdinal: 1 },
					{ name: "total", type: "decimal", keyOrdinal: null },
				],
			})
			.mockResolvedValueOnce({
				recordset: Object.assign([[1, "12345678901234567890.1234567891"]], {
					columns: [
						{ name: "id", type: sql.Int },
						{ name: "total", type: sql.VarChar },
					],
				}),
			});
		requests.mockImplementation(function (this: sql.ConnectionPool) {
			const request = new sql.Request(this);
			vi.spyOn(request, "batch").mockImplementation(guard);
			vi.spyOn(request, "query").mockImplementation((text) => query(text));
			return request;
		});
		const driver = createMssqlDriver(settings);
		await expect(
			driver.readPage({ schema: "dbo", name: "shop" }, { limit: 5, offset: 0 }),
		).resolves.toEqual({
			columns: [
				{ name: "id", type: "int", kind: "number" },
				{ name: "total", type: "decimal", kind: "decimal" },
			],
			rows: [[1, "12345678901234567890.1234567891"]],
			truncated: false,
		});
		expect(query.mock.calls[1]?.[0]).toContain(
			"CONVERT(varchar(64), [source].[total]) AS [total]",
		);
		await driver.close();
	});

	it("reads repeated pages with column types and key order from introspection", async () => {
		const { requests, guard } = fakePool();
		const total = "12345678901234567890.1234567891";
		const catalog = vi.fn().mockResolvedValue({
			recordsets: [
				[{ name: "dbo" }],
				[
					{
						schema: "dbo",
						table: "shop",
						kind: "base table",
						estimatedRows: 1,
					},
				],
				[
					{ name: "id", type: "int", systemType: "int" },
					{ name: "total", type: "amount", systemType: "decimal" },
				].map((column) => ({
					...column,
					schema: "dbo",
					table: "shop",
					nullable: false,
					default: null,
				})),
				[
					{ schema: "dbo", table: "shop", column: "total", primary: true },
					{ schema: "dbo", table: "shop", column: "id", primary: true },
				],
				[],
			],
		});
		const query = vi.fn().mockResolvedValue({
			recordset: Object.assign([[1, total]], {
				columns: [
					{ name: "id", type: sql.Int },
					{ name: "total", type: sql.VarChar },
				],
			}),
		});
		requests.mockImplementation(function (this: sql.ConnectionPool) {
			const request = new sql.Request(this);
			vi.spyOn(request, "batch").mockImplementation((text) =>
				text.includes("INFORMATION_SCHEMA.COLUMNS") ? catalog() : guard(),
			);
			vi.spyOn(request, "query").mockImplementation((text) => query(text));
			return request;
		});
		const driver = createMssqlDriver(settings);
		const { schemas } = await driver.introspect();
		const structure = schemas[0]?.tables[0];
		expect(structure?.columns[1]).toEqual({
			name: "total",
			type: "amount",
			nullable: false,
			default: null,
		});
		for (const offset of [0, 1]) {
			await expect(
				driver.readPage(
					{ schema: "dbo", name: "shop" },
					{ limit: 1, offset },
					structure,
				),
			).resolves.toMatchObject({
				rows: [[1, total]],
				columns: [
					{ name: "id", type: "int" },
					{ name: "total", type: "decimal", kind: "decimal" },
				],
			});
		}
		expect(catalog).toHaveBeenCalledOnce();
		expect(query.mock.calls).toEqual([
			[
				expect.stringContaining(
					"CONVERT(varchar(64), [source].[total]) AS [total]",
				),
			],
			[
				expect.stringContaining(
					"CONVERT(varchar(64), [source].[total]) AS [total]",
				),
			],
		]);
		expect(query.mock.calls[0]?.[0]).toContain(
			"ORDER BY [source].[total] ASC, [source].[id] ASC",
		);
		await driver.close();
	});

	it("rejects invalid limits before connecting", async () => {
		const { connect } = fakePool();
		const driver = createMssqlDriver(settings);
		const table = { schema: "dbo", name: "shop" };
		await expect(
			driver.readPage(table, { limit: 0, offset: 0 }),
		).rejects.toThrow(RangeError);
		await expect(
			driver.readPage(table, { limit: 1, offset: -1 }),
		).rejects.toThrow(RangeError);
		await expect(
			driver.execute("SELECT 1", { maxRows: 2_147_483_647, timeoutMs: 100 }),
		).rejects.toThrow(RangeError);
		await expect(
			driver.execute("SELECT 1", { maxRows: 1, timeoutMs: 0 }),
		).rejects.toThrow(RangeError);
		expect(connect).not.toHaveBeenCalled();
	});
});
