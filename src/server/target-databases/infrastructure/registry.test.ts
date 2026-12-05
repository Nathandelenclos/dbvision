import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionSettings } from "../domain/port.ts";
import { createMssqlDriver } from "./mssql/driver.ts";
import { createMysqlDriver } from "./mysql/driver.ts";
import { createPostgresDriver } from "./postgres/driver.ts";
import {
	availableEngines,
	createDriver,
	validateSqliteConfiguration,
} from "./registry.ts";

vi.mock("./postgres/driver.ts", { spy: true });
vi.mock("./mysql/driver.ts", { spy: true });
vi.mock("./mssql/driver.ts", { spy: true });

describe("driver registry", () => {
	beforeEach(() => vi.stubEnv("DBVISION_SQLITE_DIR", undefined));
	afterEach(() => vi.unstubAllEnvs());

	it("lists only engines with an adapter", () => {
		expect(availableEngines()).toEqual(["postgres", "mysql", "mssql"]);
	});

	it("builds the MySQL driver from the supplied settings", async () => {
		const settings = {
			engine: "mysql",
			host: "127.0.0.1",
			port: 3306,
			database: "shop",
			user: "dbvision",
			password: null,
			ssl: "disable",
		} satisfies ConnectionSettings;
		const driver = createDriver(settings);
		expect(createMysqlDriver).toHaveBeenCalledWith(settings);
		expect(driver).toBe(vi.mocked(createMysqlDriver).mock.results[0]?.value);
		await driver.close();
	});

	it("builds the PostgreSQL driver from the supplied settings", async () => {
		const settings = {
			engine: "postgres",
			host: "127.0.0.1",
			port: 5432,
			database: "shop",
			user: "dbvision",
			password: null,
			ssl: "disable",
		} satisfies ConnectionSettings;

		const driver = createDriver(settings);

		expect(createPostgresDriver).toHaveBeenCalledWith(settings);
		expect(driver).toBe(vi.mocked(createPostgresDriver).mock.results[0]?.value);
		await driver.close();
	});

	it("builds the SQL Server driver from the supplied settings", async () => {
		const settings = {
			engine: "mssql",
			host: "127.0.0.1",
			port: 1433,
			database: "shop",
			user: "dbvision",
			password: null,
			ssl: "verify-full",
		} satisfies ConnectionSettings;
		const driver = createDriver(settings);
		expect(createMssqlDriver).toHaveBeenCalledWith(settings);
		expect(driver).toBe(vi.mocked(createMssqlDriver).mock.results[0]?.value);
		await driver.close();
	});

	it("refuses SQLite when the directory is unset", () => {
		expect(() =>
			createDriver({ engine: "sqlite", file: "shop.sqlite" }),
		).toThrow(
			expect.objectContaining({ name: "DriverError", code: "permission" }),
		);
	});

	it("validates the directory and registers SQLite when configured", async () => {
		const directory = mkdtempSync(join(tmpdir(), "dbvision-registry-"));
		try {
			vi.stubEnv("DBVISION_SQLITE_DIR", directory);
			vi.stubEnv("DBVISION_DATA_DIR", directory);
			expect(() => validateSqliteConfiguration()).not.toThrow();
			expect(availableEngines()).toEqual([
				"postgres",
				"sqlite",
				"mysql",
				"mssql",
			]);
			const driver = createDriver({ engine: "sqlite", file: "missing.sqlite" });
			try {
				await expect(driver.test()).rejects.toMatchObject({
					code: "connection",
				});
			} finally {
				await driver.close();
			}

			const file = join(directory, "not-a-directory");
			writeFileSync(file, "");
			for (const bad of ["", "relative", file, join(directory, "absent")]) {
				vi.stubEnv("DBVISION_SQLITE_DIR", bad);
				expect(() => validateSqliteConfiguration()).toThrow(
					"DBVISION_SQLITE_DIR",
				);
			}
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("does not treat inherited properties as factories", () => {
		const settings = { engine: "constructor" } as unknown as ConnectionSettings;

		expect(() => createDriver(settings)).toThrow(
			"No database driver is available for constructor",
		);
	});
});
