import { execFileSync, fork } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeDriverContractWithFixture } from "../../../testing/driver-contract.ts";
import type { DatabaseDriver } from "../../domain/port.ts";
import { handleSqliteRequest } from "./child.ts";
import { createSqliteDriver } from "./driver.ts";

vi.mock("node:child_process", { spy: true });

function seed(path: string, sql: string) {
	const db = new Database(path);
	try {
		db.exec(sql);
	} finally {
		db.close();
	}
}

function createDirectories() {
	const root = mkdtempSync(join(tmpdir(), "dbvision-sqlite-"));
	const directory = join(root, "targets");
	const dataDirectory = join(root, "data");
	const outside = join(root, "targets-other");
	for (const path of [directory, dataDirectory, outside]) mkdirSync(path);
	return { root, directory, dataDirectory, outside };
}

function open(file: string, directory: string, dataDirectory: string) {
	return createSqliteDriver(
		{ engine: "sqlite", file },
		directory,
		dataDirectory,
	);
}

describeDriverContractWithFixture("sqlite", {
	start: async () => {
		const fixture = createDirectories();
		try {
			seed(
				join(fixture.directory, "shop.sqlite"),
				readFileSync(
					new URL("../../../../../dev/seed/sqlite.sql", import.meta.url),
					"utf8",
				),
			);
		} catch (error) {
			rmSync(fixture.root, { recursive: true, force: true });
			throw error;
		}
		return {
			...fixture,
			stop: async () => rmSync(fixture.root, { recursive: true, force: true }),
		};
	},
	connect: ({ directory, dataDirectory }) =>
		open("shop.sqlite", directory, dataDirectory),
});

describe("SQLite driver", () => {
	const limits = { maxRows: 10, timeoutMs: 2000 };
	const permission = { name: "DriverError", code: "permission" };
	const drivers: DatabaseDriver[] = [];
	let paths: ReturnType<typeof createDirectories>;

	beforeEach(() => {
		vi.mocked(fork).mockClear();
		paths = createDirectories();
		seed(
			join(paths.directory, "shop.sqlite"),
			"CREATE TABLE items (id INTEGER PRIMARY KEY);",
		);
		seed(
			join(paths.outside, "other.sqlite"),
			"CREATE TABLE outside_items (id INTEGER);",
		);
		seed(
			join(paths.dataDirectory, "dbvision.db"),
			"CREATE TABLE metadata (id INTEGER);",
		);
	});

	afterEach(async () => {
		try {
			for (const driver of drivers.splice(0)) await driver.close();
		} finally {
			vi.unstubAllEnvs();
			rmSync(paths.root, { recursive: true, force: true });
		}
	});

	function driver(file = "shop.sqlite", directory = paths.directory) {
		const adapter = open(file, directory, paths.dataDirectory);
		drivers.push(adapter);
		return adapter;
	}

	it("opens relative, absolute and symlinked paths inside the configured directory", async () => {
		symlinkSync("shop.sqlite", join(paths.directory, "alias.sqlite"));
		for (const file of [
			"shop.sqlite",
			join(paths.directory, "shop.sqlite"),
			"alias.sqlite",
		]) {
			await expect(driver(file).test()).resolves.toBeUndefined();
		}
	});

	it("rejects NUL before resolving the path and distinguishes missing files inside the directory", async () => {
		await expect(driver("shop.sqlite\0").test()).rejects.toMatchObject(
			permission,
		);
		await expect(driver("absent.sqlite").test()).rejects.toMatchObject({
			code: "connection",
		});
	});

	it("rejects dot-dot and absolute paths outside, even when the file does not exist", async () => {
		for (const file of [
			"../targets-other/other.sqlite",
			"../targets-other/absent.sqlite",
			join(paths.outside, "other.sqlite"),
			join(paths.outside, "absent.sqlite"),
		]) {
			await expect(driver(file).test()).rejects.toMatchObject(permission);
		}
	});

	it("rejects a symlink into a directory whose name only shares the configured prefix", async () => {
		symlinkSync(
			join(paths.outside, "other.sqlite"),
			join(paths.directory, "escape.sqlite"),
		);
		await expect(driver("escape.sqlite").test()).rejects.toMatchObject(
			permission,
		);
	});

	it("rejects a canonical filename that better-sqlite3 would trim", async () => {
		writeFileSync(join(paths.directory, "trim.sqlite "), "");
		symlinkSync(
			join(paths.outside, "other.sqlite"),
			join(paths.directory, "trim.sqlite"),
		);
		await expect(driver("trim.sqlite ").test()).rejects.toMatchObject(
			permission,
		);
	});

	it("rejects files under the real data directory even when the allowed directory contains it or sits inside it", async () => {
		const dataDirectory = join(paths.root, "data-alias");
		symlinkSync(paths.dataDirectory, dataDirectory);
		const uppercase = join(paths.root, "DATA");
		if (!existsSync(uppercase)) symlinkSync(paths.dataDirectory, uppercase);
		const nested = join(paths.dataDirectory, "targets");
		mkdirSync(nested);
		seed(join(nested, "shop.sqlite"), "");
		for (const [file, directory] of [
			["data-alias/dbvision.db", paths.root],
			["DATA/dbvision.db", paths.root],
			["dbvision.db", paths.dataDirectory],
			["shop.sqlite", nested],
		] as const) {
			const adapter = open(file, directory, dataDirectory);
			drivers.push(adapter);
			await expect(adapter.test()).rejects.toMatchObject(permission);
		}
	});

	it("rejects a FIFO before SQLite opens it", async () => {
		execFileSync("mkfifo", [join(paths.directory, "pipe")]);
		await expect(driver("pipe").test()).rejects.toMatchObject(permission);
	});

	it("rejects writes and VACUUM INTO without creating the output file", async () => {
		const adapter = driver();
		const output = join(paths.directory, "copy.sqlite");
		for (const sql of [
			"INSERT INTO items VALUES (1)",
			"CREATE TABLE written (id INTEGER)",
			`VACUUM INTO '${output}'`,
		]) {
			await expect(adapter.execute(sql, limits)).rejects.toMatchObject({
				code: "read-only",
			});
		}
		expect(existsSync(output)).toBe(false);
		expect(
			(await adapter.execute("SELECT id FROM items", limits)).rows,
		).toEqual([]);
	});

	it("closes attachments with their handle", async () => {
		const adapter = driver();
		const outside = join(paths.outside, "other.sqlite");
		await expect(
			adapter.execute(`ATTACH '${outside}' AS extra`, limits),
		).resolves.toEqual({
			columns: [],
			rows: [],
			truncated: false,
		});
		await expect(
			adapter.execute("SELECT * FROM extra.outside_items", limits),
		).rejects.toMatchObject({ name: "DriverError" });
	});

	it("disables SQL extension loading", async () => {
		await expect(
			driver().execute("SELECT load_extension('unavailable')", limits),
		).rejects.toMatchObject(permission);
	});

	it("discards changes to process-wide SQLite settings before the next request", async () => {
		const adapter = driver();
		await adapter.execute("PRAGMA hard_heap_limit = 1048576", limits);
		expect(
			(await adapter.execute("PRAGMA hard_heap_limit", limits)).rows,
		).toEqual([[0]]);
	});

	it("runs in a child with an empty environment and kills it on close", async () => {
		vi.stubEnv("DBVISION_MASTER_KEY", "test-marker");
		const adapter = driver();
		await adapter.test();
		expect(fork).toHaveBeenCalledTimes(1);
		expect(fork).toHaveBeenCalledWith(
			expect.any(URL),
			expect.objectContaining({
				env: {},
				execArgv: [expect.stringMatching(/^--max-old-space-size=/)],
			}),
		);
		const child = vi.mocked(fork).mock.results[0]?.value;
		await adapter.close();
		expect(child?.signalCode).toBe("SIGKILL");
	});

	it("kills a runaway recursive CTE and starts a fresh process for the next request", async () => {
		const adapter = driver();
		await adapter.test();
		const previous = vi.mocked(fork).mock.results[0]?.value;
		const longQuery = adapter.execute(
			"WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq) SELECT sum(n) FROM seq",
			{ ...limits, timeoutMs: 150 },
		);
		const nextQuery = adapter.execute("SELECT 1", limits);
		await expect(longQuery).rejects.toMatchObject({
			name: "DriverError",
			code: "timeout",
		});
		expect(previous?.signalCode).toBe("SIGKILL");
		await expect(nextQuery).resolves.toMatchObject({ rows: [[1]] });
		expect(fork).toHaveBeenCalledTimes(2);
		expect(vi.mocked(fork).mock.results[1]?.value.pid).not.toBe(previous?.pid);
	});

	it("cancels the active and queued requests when closed", async () => {
		const adapter = driver();
		await adapter.test();
		const first = adapter.execute("SELECT 1", limits);
		const second = adapter.execute("SELECT 2", limits);
		const results = Promise.allSettled([first, second]);
		await Promise.resolve();
		await adapter.close();
		expect(await results).toEqual([
			{
				status: "rejected",
				reason: expect.objectContaining({ code: "connection" }),
			},
			{
				status: "rejected",
				reason: expect.objectContaining({ code: "connection" }),
			},
		]);
		expect(fork).toHaveBeenCalledTimes(1);
	});

	it("rejects invalid limits before forking", async () => {
		const adapter = driver();
		await expect(
			adapter.execute("SELECT 1", { ...limits, maxRows: 0 }),
		).rejects.toMatchObject({ code: "other" });
		await expect(
			adapter.readPage(
				{ schema: "main", name: "items" },
				{ limit: 1, offset: -1 },
			),
		).rejects.toMatchObject({ code: "other" });
		expect(fork).not.toHaveBeenCalled();
	});

	it("preserves JSON-safe integer, binary and special real values and assigns a kind per column", async () => {
		const result = await driver().execute(
			"SELECT 9007199254740993 AS large, X'01FF' AS bytes, 1e999 AS infinite, NULL AS unknown",
			limits,
		);
		expect(result.rows).toEqual([
			["9007199254740993", "Af8=", "Infinity", null],
		]);
		expect(result.columns.map(({ kind }) => kind)).toEqual([
			"bigint",
			"binary",
			"number",
			"other",
		]);
	});

	it("reports binary only when every value in a BLOB column is bytes", async () => {
		seed(
			join(paths.directory, "shop.sqlite"),
			`
			CREATE TABLE blobs (pure BLOB, loose BLOB, texts BLOB);
			INSERT INTO blobs VALUES (X'01FF', X'01FF', 'YQ==');
			INSERT INTO blobs VALUES (X'', 'YQ==', 'YQ==');
		`,
		);
		const result = await driver().execute("SELECT * FROM blobs", limits);
		expect(result.columns.map(({ kind }) => kind)).toEqual([
			"binary",
			"other",
			"text",
		]);
		expect(result.rows).toEqual([
			["Af8=", "Af8=", "YQ=="],
			["", "YQ==", "YQ=="],
		]);
	});

	it("quotes identifiers in pages and resolves implicit composite foreign keys", async () => {
		seed(
			join(paths.directory, "shop.sqlite"),
			`
			CREATE TABLE parent (first INTEGER, second INTEGER, PRIMARY KEY (first, second)) WITHOUT ROWID;
			CREATE TABLE "odd""table" ("odd""column" TEXT, a INTEGER, b INTEGER,
				FOREIGN KEY (a, b) REFERENCES parent);
			INSERT INTO parent VALUES (1, 2);
			INSERT INTO "odd""table" VALUES ('x'' OR 1 = 1', 1, 2), ('y', 1, 2);
		`,
		);
		const adapter = driver();
		const structure = await adapter.introspect();
		expect(structure.schemas).toMatchObject([
			{
				name: "main",
				tables: expect.arrayContaining([
					expect.objectContaining({
						name: 'odd"table',
						estimatedRows: null,
						foreignKeys: [
							{
								name: 'odd"table_a_b_fkey',
								columns: ["a", "b"],
								references: {
									schema: "main",
									table: "parent",
									columns: ["first", "second"],
								},
							},
						],
					}),
				]),
			},
		]);
		await expect(
			adapter.readPage(
				{ schema: "main", name: 'odd"table' },
				{
					limit: 10,
					offset: 0,
					orderBy: [{ column: 'odd"column', direction: "desc" }],
					filters: [
						{ operator: "eq", column: 'odd"column', value: "x' OR 1 = 1" },
					],
				},
			),
		).resolves.toMatchObject({ rows: [["x' OR 1 = 1", 1, 2]] });
	});

	it("handles dynamic types and unsupported catalog objects in the child request handler", () => {
		const file = "shop.sqlite";
		seed(
			join(paths.directory, file),
			`
			CREATE TABLE entries (id INTEGER, enabled BOOLEAN, price NUMERIC, label TEXT DEFAULT 'x');
			CREATE INDEX expression ON entries (lower(label));
			INSERT INTO entries VALUES (1, 1, 1.25, 'x'), (9007199254740993, 0, 2, NULL);
		`,
		);
		const request = {
			file,
			directory: paths.directory,
			dataDirectory: paths.dataDirectory,
			timeoutMs: 2000,
		};
		const table = { schema: "main", name: "entries" };
		const catalog = handleSqliteRequest({
			...request,
			operation: { kind: "introspect" },
		});
		expect(catalog).toMatchObject({
			ok: true,
			value: {
				schemas: [
					{
						tables: expect.arrayContaining([
							expect.objectContaining({
								name: "entries",
								indexes: [],
								columns: expect.arrayContaining([
									expect.objectContaining({ name: "label", default: "'x'" }),
								]),
							}),
						]),
					},
				],
			},
		});
		const page = handleSqliteRequest({
			...request,
			operation: {
				kind: "page",
				table,
				page: {
					limit: 10,
					offset: 0,
					orderBy: [{ column: "id", direction: "asc" }],
				},
			},
		});
		expect(page).toMatchObject({
			ok: true,
			value: {
				rows: [
					["1", true, "1.25", "x"],
					["9007199254740993", false, "2", null],
				],
			},
		});
		const result = handleSqliteRequest({
			...request,
			operation: {
				kind: "execute",
				sql: "SELECT label FROM entries ORDER BY id",
				maxRows: 1,
			},
		});
		expect(result).toMatchObject({
			ok: true,
			value: { rows: [["x"]], truncated: true },
		});
		expect(
			handleSqliteRequest({ ...request, operation: { kind: "test" } }),
		).toMatchObject({ ok: true });
		expect(
			handleSqliteRequest({
				...request,
				file: "absent",
				operation: { kind: "test" },
			}),
		).toMatchObject({ ok: false, code: "connection" });
		expect(
			handleSqliteRequest({
				...request,
				file: "../absent",
				operation: { kind: "test" },
			}),
		).toMatchObject({ ok: false, code: "permission" });
		expect(
			handleSqliteRequest({
				...request,
				operation: {
					kind: "execute",
					sql: "SELECT 1; SELECT 2",
					maxRows: 1,
				},
			}),
		).toMatchObject({ ok: false, code: "syntax" });
	});
});
