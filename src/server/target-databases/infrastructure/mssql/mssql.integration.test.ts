import { randomBytes } from "node:crypto";
import sql from "mssql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	query,
	type SampleDatabase,
	startSampleDatabase,
} from "../../../testing/databases.ts";
import { describeDriverContractWithFixture } from "../../../testing/driver-contract.ts";
import type { ServerConnectionSettings } from "../../domain/port.ts";
import { readCursor } from "./cursor.ts";
import { createMssqlDriver, poolConfig } from "./driver.ts";
import { toDriverError } from "./errors.ts";

type Settings = ServerConnectionSettings<"mssql">;
const limits = { maxRows: 10, timeoutMs: 5_000 };

describe("SQL Server adapter", () => {
	let database: SampleDatabase<"mssql">;
	let reader: Settings;

	async function login(
		user: "contract_reader" | "permission_probe",
	): Promise<Settings> {
		const password = `Aa1!${randomBytes(24).toString("base64url")}`;
		await query(
			{ ...database.config, database: "master" },
			`CREATE LOGIN [${user}] WITH PASSWORD = '${password}'`,
		);
		await query(database.config, `CREATE USER [${user}] FOR LOGIN [${user}]`);
		return { ...database.config, user, password };
	}

	beforeAll(async () => {
		database = await startSampleDatabase("mssql");
		reader = await login("contract_reader");
		await query(
			database.config,
			"ALTER ROLE db_datareader ADD MEMBER contract_reader",
		);
		await query(
			database.config,
			"CREATE SEQUENCE dbo.permission_sequence AS int",
		);
	});

	afterAll(async () => {
		await database?.stop();
	});

	describeDriverContractWithFixture("mssql", {
		slowStatement: `SELECT SUM(CONVERT(bigint, a.quantity) * b.quantity)
			FROM order_items AS a CROSS JOIN order_items AS b OPTION (MAXDOP 1)`,
		start: async () => ({ config: reader, stop: async () => {} }),
		connect: ({ config }) => createMssqlDriver(config),
		connectWithWrongPassword: ({ config }) =>
			createMssqlDriver({
				...config,
				password: randomBytes(24).toString("base64url"),
			}),
	});

	async function withProbe(
		grants: string,
		verify: (settings: Settings) => Promise<void>,
		cleanup = "",
	) {
		const settings = await login("permission_probe");
		try {
			await query(database.config, grants);
			await verify(settings);
		} finally {
			if (cleanup) await query(database.config, cleanup);
			await query(
				database.config,
				"DROP USER permission_probe; USE master; DROP LOGIN permission_probe",
			);
		}
	}

	it.each([
		"GRANT SELECT TO permission_probe",
		"GRANT SELECT ON dbo.categories TO permission_probe",
	])("accepts a reader with %s", async (grant) => {
		await withProbe(grant, async (settings) => {
			const driver = createMssqlDriver(settings);
			try {
				await driver.test();
				await expect(
					driver.execute("SELECT id FROM dbo.categories WHERE id = 1", limits),
				).resolves.toMatchObject({ rows: [[1]] });
			} finally {
				await driver.close();
			}
		});
	});

	it("accepts the default db_datareader while the fixed-role schema exists", async () => {
		expect(
			await query(
				database.config,
				"SELECT name FROM sys.schemas WHERE name = 'db_datareader'",
			),
		).toEqual([{ name: "db_datareader" }]);
		const driver = createMssqlDriver(reader);
		try {
			await expect(driver.test()).resolves.toBeUndefined();
			await expect(
				driver.execute("SELECT NEXT VALUE FOR dbo.permission_sequence", limits),
			).rejects.toMatchObject({ code: "read-only" });
		} finally {
			await driver.close();
		}
	});

	async function expectRefused(settings: Settings) {
		const driver = createMssqlDriver(settings);
		try {
			const refusal = {
				code: "permission",
				message: expect.stringContaining("db_datareader"),
			};
			await expect(driver.test()).rejects.toMatchObject(refusal);
			await expect(driver.introspect()).rejects.toMatchObject(refusal);
			await expect(
				driver.readPage(
					{ schema: "dbo", name: "categories" },
					{ limit: 1, offset: 0 },
				),
			).rejects.toMatchObject(refusal);
			await expect(driver.execute("SELECT 1", limits)).rejects.toMatchObject(
				refusal,
			);
		} finally {
			await driver.close();
		}
	}

	it("refuses the container administrator", async () => {
		await expectRefused(database.config);
	});

	it.each([
		["db_owner", "ALTER ROLE db_owner ADD MEMBER permission_probe"],
		["db_datawriter", "ALTER ROLE db_datawriter ADD MEMBER permission_probe"],
		["db_ddladmin", "ALTER ROLE db_ddladmin ADD MEMBER permission_probe"],
		["object INSERT", "GRANT INSERT ON dbo.categories TO permission_probe"],
		[
			"column UPDATE",
			"GRANT UPDATE ON dbo.categories (name) TO permission_probe",
		],
		["schema UPDATE", "GRANT UPDATE ON SCHEMA::dbo TO permission_probe"],
		[
			"nested role DELETE",
			`CREATE ROLE writer_role; CREATE ROLE nested_role;
			GRANT DELETE ON dbo.categories TO writer_role;
			ALTER ROLE writer_role ADD MEMBER nested_role;
			ALTER ROLE nested_role ADD MEMBER permission_probe`,
			"ALTER ROLE nested_role DROP MEMBER permission_probe; ALTER ROLE writer_role DROP MEMBER nested_role; DROP ROLE writer_role; DROP ROLE nested_role",
		],
		[
			"public INSERT",
			"GRANT INSERT ON dbo.categories TO public",
			"REVOKE INSERT ON dbo.categories FROM public",
		],
		[
			"procedure EXECUTE",
			"GRANT EXECUTE ON dbo.probe_write TO permission_probe",
		],
		[
			"user IMPERSONATE",
			"GRANT IMPERSONATE ON USER::contract_reader TO permission_probe",
		],
		[
			"login IMPERSONATE",
			"USE master; GRANT IMPERSONATE ON LOGIN::contract_reader TO permission_probe",
		],
		[
			"object ownership",
			"ALTER AUTHORIZATION ON OBJECT::dbo.categories TO permission_probe",
			"ALTER AUTHORIZATION ON OBJECT::dbo.categories TO SCHEMA OWNER",
		],
		[
			"schema ownership",
			"CREATE SCHEMA probe_schema AUTHORIZATION permission_probe",
			"DROP SCHEMA probe_schema",
		],
		[
			"role ALTER",
			"CREATE ROLE probe_role; GRANT ALTER ON ROLE::probe_role TO permission_probe",
			"DROP ROLE probe_role",
		],
		[
			"server bulk administration",
			"USE master; GRANT ADMINISTER BULK OPERATIONS TO permission_probe",
		],
		[
			"hidden object with INSERT",
			`GRANT INSERT ON dbo.categories TO permission_probe;
			DENY VIEW DEFINITION ON dbo.categories TO permission_probe`,
		],
		[
			"hidden database catalog",
			`GRANT INSERT ON dbo.categories TO permission_probe;
			DENY VIEW DEFINITION TO permission_probe`,
		],
		[
			"hidden server catalog",
			`GRANT INSERT ON dbo.categories TO permission_probe;
			USE master; DENY VIEW ANY DEFINITION TO permission_probe`,
		],
	] as const)("refuses %s", async (label, grants, cleanup?: string) => {
		const needsProcedure = label === "procedure EXECUTE";
		if (needsProcedure) {
			await query(
				database.config,
				"CREATE PROCEDURE dbo.probe_write AS INSERT INTO dbo.categories VALUES (9000, 'Probe')",
			);
		}
		try {
			await withProbe(grants, expectRefused, cleanup);
		} finally {
			if (needsProcedure)
				await query(database.config, "DROP PROCEDURE dbo.probe_write");
		}
	});

	it("refuses a new write grant when the cached verdict expires", async () => {
		await withProbe("GRANT SELECT TO permission_probe", async (settings) => {
			const driver = createMssqlDriver(settings);
			try {
				await driver.test();
				await query(
					database.config,
					"GRANT INSERT ON dbo.categories TO permission_probe",
				);
				const now = performance.now();
				const clock = vi
					.spyOn(performance, "now")
					.mockReturnValue(now + 61_000);
				try {
					await expect(
						driver.execute("SELECT 1", limits),
					).rejects.toMatchObject({ code: "permission" });
				} finally {
					clock.mockRestore();
				}
			} finally {
				await driver.close();
			}
		});
	});

	it("the SQL Server cursor refuses writes even when tested with a writer", async () => {
		const pool = await new sql.ConnectionPool(
			poolConfig(database.config),
		).connect();
		try {
			await pool
				.request()
				.batch(
					"CREATE PROCEDURE dbo.cursor_probe AS INSERT INTO dbo.categories VALUES (9001, 'Probe')",
				);
			for (const statement of [
				"COMMIT; INSERT INTO dbo.categories VALUES (9001, 'Probe')",
				"SELECT id INTO dbo.cursor_probe_table FROM dbo.categories",
				"EXEC dbo.cursor_probe",
			]) {
				const error = await readCursor(pool, statement, limits).then(
					() => undefined,
					(failure: unknown) => failure,
				);
				// The engine refuses with 16937 or 16938, then mssql reports 16945 last.
				expect(error).toBeInstanceOf(sql.RequestError);
				const { precedingErrors } = error as {
					precedingErrors?: { number?: number }[];
				};
				expect([16937, 16938]).toContain(precedingErrors?.[0]?.number);
				expect(toDriverError(error)).toMatchObject({ code: "read-only" });
			}
			expect(
				(
					await pool
						.request()
						.query("SELECT id FROM dbo.categories WHERE id = 9001")
				).recordset,
			).toEqual([]);
			expect(
				(
					await pool
						.request()
						.query("SELECT OBJECT_ID('dbo.cursor_probe_table') AS id")
				).recordset,
			).toEqual([{ id: null }]);
		} finally {
			await pool.request().batch("DROP PROCEDURE IF EXISTS dbo.cursor_probe");
			await pool.close();
		}
	});

	it("browses wide decimals and money exactly and sorts them as numbers", async () => {
		await query(
			database.config,
			`CREATE TABLE dbo.exact_numbers (id int PRIMARY KEY, wide decimal(38,10), cash money);
			INSERT INTO dbo.exact_numbers VALUES
				(1, 9.5, 9),
				(2, 12345678901234567890.1234567891, 922337203685477.5807),
				(3, 10, 10)`,
		);
		const driver = createMssqlDriver(reader);
		try {
			const page = await driver.readPage(
				{ schema: "dbo", name: "exact_numbers" },
				{
					limit: 10,
					offset: 0,
					orderBy: [{ column: "wide", direction: "asc" }],
				},
			);
			expect(page.columns.map(({ type, kind }) => [type, kind])).toEqual([
				["int", "number"],
				["decimal", "decimal"],
				["money", "decimal"],
			]);
			expect(page.rows).toEqual([
				[1, "9.5000000000", "9.0000"],
				[3, "10.0000000000", "10.0000"],
				[2, "12345678901234567890.1234567891", "922337203685477.5807"],
			]);
		} finally {
			await driver.close();
			await query(database.config, "DROP TABLE dbo.exact_numbers");
		}
	});

	it("keeps duplicate names and fetches independent concurrent cursor results", async () => {
		const driver = createMssqlDriver(reader);
		try {
			const results = await Promise.all([
				driver.execute("SELECT 1 AS rowstat, 2 AS rowstat", limits),
				driver.execute("SELECT 3 AS id WHERE 1 = 0", limits),
				driver.execute(
					"SELECT CAST(9007199254740993 AS bigint) AS id, 0xDEAD AS value",
					limits,
				),
			]);
			expect(results[0]).toMatchObject({
				columns: [{ name: "rowstat" }, { name: "rowstat" }],
				rows: [[1, 2]],
			});
			expect(results[1]).toMatchObject({ columns: [{ name: "id" }], rows: [] });
			expect(results[2]).toMatchObject({
				rows: [["9007199254740993", "3q0="]],
			});
		} finally {
			await driver.close();
		}
	});
});
