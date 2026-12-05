import { afterAll, beforeAll, expect, it } from "vitest";
import { createConnectionDrivers } from "./connections/application/queries/connection-drivers.ts";
import { auditedDriver } from "./query-log/application/index.ts";
import type { DatabaseDriver } from "./target-databases/domain/port.ts";
import { createPostgresDriver } from "./target-databases/infrastructure/postgres/driver.ts";
import {
	type SampleDatabase,
	startSampleDatabase,
} from "./testing/databases.ts";
import { runTool, type ToolContext } from "./tools/application/index.ts";
import { createToolConnections } from "./tools/infrastructure/connections.ts";

let database: SampleDatabase<"postgres">;
let driver: DatabaseDriver;
let context: ToolContext;
const connectionId = "shop";
const userId = "owner";

beforeAll(async () => {
	database = await startSampleDatabase("postgres");
	driver = createPostgresDriver(database.config);
	const { password: _password, ...target } = database.config;
	const aiDataMode = "results";
	const drivers = createConnectionDrivers(
		{
			connections: {
				find: async (owner, id) =>
					owner === userId && id === connectionId
						? {
								connection: {
									id,
									userId: owner,
									name: "Shop",
									aiDataMode,
									target,
								},
								password: null,
							}
						: undefined,
			},
			openSecret: () => {
				throw new Error("No stored secret in this fixture");
			},
			createDriver: () => driver,
		},
		(raw, scope) => auditedDriver(raw, scope, () => {}),
	);
	context = {
		userId,
		origin: "assistant",
		connections: createToolConnections(
			{
				list: async () => [],
				get: async (owner, id) =>
					owner === userId && id === connectionId
						? {
								...target,
								id,
								name: "Shop",
								aiDataMode,
								file: null,
								hasPassword: false,
								createdAt: new Date(0),
								updatedAt: new Date(0),
							}
						: undefined,
			},
			{ getStructure: async () => undefined },
			drivers.open,
		),
	};
});

afterAll(async () => {
	try {
		await driver?.close();
	} finally {
		await database?.stop();
	}
});

it("samples seeded PostgreSQL rows", async () => {
	expect(
		await runTool(
			"sample_rows",
			{ connectionId, schema: "public", table: "orders", limit: 2 },
			context,
		),
	).toMatchObject({
		ok: true,
		value: {
			columns: [
				expect.objectContaining({ name: "id" }),
				expect.objectContaining({ name: "customer_id" }),
				expect.objectContaining({ name: "status" }),
				expect.objectContaining({ name: "created_at" }),
			],
			rows: [expect.any(Array), expect.any(Array)],
			truncated: true,
		},
	});
});

it("runs a read-only query on the seeded data", async () => {
	expect(
		await runTool(
			"run_query",
			{ connectionId, sql: "SELECT id FROM orders ORDER BY id", maxRows: 2 },
			context,
		),
	).toMatchObject({
		ok: true,
		value: { rows: [[1], [2]], truncated: true },
	});
});

it("reports a PostgreSQL INSERT as read-only", async () => {
	expect(
		await runTool(
			"run_query",
			{
				connectionId,
				sql: "INSERT INTO categories (id, name) VALUES (21, 'Sample')",
			},
			context,
		),
	).toEqual({
		ok: false,
		error: {
			code: "read-only",
			message: "The database connection is read-only.",
		},
	});
});
