import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	type SampleDatabase,
	startSampleDatabase,
} from "../../../testing/databases.ts";
import { describeDriverContract } from "../../../testing/driver-contract.ts";
import type { DatabaseDriver } from "../../domain/port.ts";
import { createPostgresDriver } from "./driver.ts";

describeDriverContract("postgres", createPostgresDriver);

// PostgreSQL cases the engine-neutral contract cannot express.
describe("postgres driver", () => {
	const limits = { maxRows: 100, timeoutMs: 10_000 };
	let database: SampleDatabase<"postgres">;
	let driver: DatabaseDriver;

	beforeAll(async () => {
		database = await startSampleDatabase("postgres");
		driver = createPostgresDriver(database.config);
	});

	afterAll(async () => {
		await driver?.close();
		await database?.stop();
	});

	it("runs statements a cursor cannot hold, still capped", async () => {
		const explain = await driver.execute(
			"EXPLAIN SELECT * FROM orders",
			limits,
		);
		const show = await driver.execute("SHOW server_version", {
			...limits,
			maxRows: 1,
		});

		expect(explain.columns).toEqual([
			{ name: "QUERY PLAN", type: "text", kind: "text" },
		]);
		expect(explain.rows.length).toBeGreaterThan(0);
		expect(show.rows).toHaveLength(1);
	});

	it("refuses a write hidden in a WITH clause", async () => {
		await expect(
			driver.execute(
				"WITH gone AS (DELETE FROM order_items RETURNING id) SELECT count(*) FROM gone",
				limits,
			),
		).rejects.toMatchObject({ code: "read-only" });
	});

	it("refuses to end the read-only transaction and write after it", async () => {
		await expect(
			driver.execute("COMMIT; DELETE FROM order_items", limits),
		).rejects.toMatchObject({ code: "syntax" });
		const [[count]] = (
			await driver.execute("SELECT count(*) FROM order_items", limits)
		).rows as [[unknown]];

		expect(count).toBe("30000");
	});

	it("serializes PostgreSQL types to JSON-safe values", async () => {
		const result = await driver.execute(
			`SELECT 9007199254740993::bigint, '\\x01ff'::bytea, interval '1 day 2 hours',
				timestamptz '2024-01-02 03:04:05+02', date '2024-01-02', '{"a": [1, null]}'::jsonb,
				ARRAY[1, 2], 'NaN'::float8, true, 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'::uuid,
				time '03:04:05'`,
			limits,
		);

		expect(result.rows).toEqual([
			[
				"9007199254740993",
				"Af8=",
				"P1DT2H",
				"2024-01-02T01:04:05+00:00",
				"2024-01-02",
				{ a: [1, null] },
				[1, 2],
				"NaN",
				true,
				"a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
				"03:04:05",
			],
		]);
		expect(result.columns.map((column) => [column.type, column.kind])).toEqual([
			["bigint", "bigint"],
			["bytea", "binary"],
			["interval", "other"],
			["timestamp with time zone", "datetime"],
			["date", "date"],
			["jsonb", "json"],
			["integer[]", "other"],
			["double precision", "number"],
			["boolean", "boolean"],
			["uuid", "uuid"],
			["time without time zone", "time"],
		]);
	});

	it("leaves no session state behind for the next call", async () => {
		await driver.execute("PREPARE leaked AS SELECT 1", limits);

		await expect(
			driver.execute("EXECUTE leaked", limits),
		).rejects.toMatchObject({
			name: "DriverError",
			message: expect.stringContaining("leaked"),
		});
	});

	it("leaves no session setting behind", async () => {
		await driver.execute("SET search_path = nowhere", limits);
		const [[searchPath]] = (await driver.execute("SHOW search_path", limits))
			.rows as [[unknown]];

		expect(searchPath).toBe('"$user", public');
	});
});
