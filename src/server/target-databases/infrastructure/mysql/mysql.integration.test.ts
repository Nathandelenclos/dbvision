import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	type SampleDatabase,
	startSampleDatabase,
} from "../../../testing/databases.ts";
import { describeDriverContract } from "../../../testing/driver-contract.ts";
import type { DatabaseDriver } from "../../domain/port.ts";
import { createMysqlDriver } from "./driver.ts";

describeDriverContract("mysql", createMysqlDriver);

describe("MySQL read-only DDL", () => {
	const limits = { maxRows: 100, timeoutMs: 10_000 };
	let database: SampleDatabase<"mysql">;
	let driver: DatabaseDriver;

	beforeAll(async () => {
		database = await startSampleDatabase("mysql");
		driver = createMysqlDriver(database.config);
	});

	afterAll(async () => {
		await driver?.close();
		await database?.stop();
	});

	it.each(["CREATE TABLE unexpected_table (id INT)", "DROP TABLE categories"])(
		"refuses %s and preserves the schema",
		async (sql) => {
			await expect(driver.execute(sql, limits)).rejects.toMatchObject({
				code: "read-only",
			});
			const tables = (await driver.introspect()).schemas.flatMap((schema) =>
				schema.tables.map((table) => table.name),
			);
			expect(tables).toContain("categories");
			expect(tables).not.toContain("unexpected_table");
		},
	);
});
