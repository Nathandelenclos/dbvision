import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
	DatabaseDriver,
	DatabaseStructure,
	DriverFactory,
	Engine,
	ServerConnectionSettings,
	ServerEngine,
	Table,
} from "../target-databases/domain/port.ts";
import { startSampleDatabase } from "./databases.ts";

export function describeDriverContract<E extends ServerEngine>(
	engine: E,
	createDriver: DriverFactory<ServerConnectionSettings<NoInfer<E>>>,
	slowStatement?: string,
) {
	describeDriverContractWithFixture(engine, {
		slowStatement,
		start: () => startSampleDatabase(engine),
		connect: ({ config }) => createDriver(config),
		connectWithWrongPassword: ({ config }) =>
			createDriver({ ...config, password: "wrong" }),
	});
}

/**
 * Behavior every DatabaseDriver adapter must have (ADR-0010), checked against the sample
 * shop database of dev/seed.
 * Type names differ between engines, so types are matched loosely.
 */
export function describeDriverContractWithFixture<
	Fixture extends { stop(): Promise<void> },
>(
	engine: Engine,
	fixture: {
		slowStatement?: string | undefined;
		start(): Promise<Fixture>;
		connect(database: Fixture): DatabaseDriver;
		connectWithWrongPassword?(database: Fixture): DatabaseDriver;
	},
) {
	describe(`${engine} driver contract`, () => {
		let database: Fixture;
		let driver: DatabaseDriver;
		let structure: DatabaseStructure;

		beforeAll(async () => {
			database = await fixture.start();
			driver = fixture.connect(database);
			structure = await driver.introspect();
		});

		afterAll(async () => {
			await driver?.close();
			await database?.stop();
		});

		function table(name: string): Table {
			const found = structure.schemas
				.flatMap((schema) => schema.tables)
				.find((table) => table.name === name);
			if (!found) throw new Error(`table ${name} not found`);
			return found;
		}

		function schemaOf(name: string): string | undefined {
			return structure.schemas.find((schema) =>
				schema.tables.some((table) => table.name === name),
			)?.name;
		}

		it("connects", async () => {
			await expect(driver.test()).resolves.toBeUndefined();
		});

		it("opens new connections when used after close", async () => {
			await driver.close();

			await expect(driver.test()).resolves.toBeUndefined();
		});

		const { connectWithWrongPassword } = fixture;
		if (connectWithWrongPassword) {
			it("rejects a wrong password with the auth code", async () => {
				const wrong = connectWithWrongPassword(database);
				try {
					await expect(wrong.test()).rejects.toMatchObject({
						name: "DriverError",
						code: "auth",
					});
				} finally {
					await wrong.close();
				}
			});
		}

		it("lists the shop tables and the view in one schema", () => {
			const schema = structure.schemas.find(
				(schema) => schema.name === schemaOf("orders"),
			);

			expect(schema?.tables.map(({ name, kind }) => ({ name, kind }))).toEqual(
				expect.arrayContaining([
					{ name: "categories", kind: "base table" },
					{ name: "customers", kind: "base table" },
					{ name: "products", kind: "base table" },
					{ name: "orders", kind: "base table" },
					{ name: "order_items", kind: "base table" },
					{ name: "order_totals", kind: "view" },
				]),
			);
		});

		it("reports a non-negative row estimate or null for each base table", () => {
			for (const schema of structure.schemas) {
				for (const table of schema.tables) {
					if (table.kind !== "base table" || table.estimatedRows === null)
						continue;
					expect(Number.isFinite(table.estimatedRows)).toBe(true);
					expect(table.estimatedRows).toBeGreaterThanOrEqual(0);
				}
			}
		});

		it("reports null row estimates for views", () => {
			for (const schema of structure.schemas) {
				for (const table of schema.tables) {
					if (table.kind === "view") expect(table.estimatedRows).toBeNull();
				}
			}
		});

		it("lists columns in table order with their type and nullability", () => {
			const columns = table("customers").columns;

			expect(columns.map((column) => column.name)).toEqual([
				"id",
				"name",
				"email",
				"created_at",
			]);
			expect(columns).toEqual([
				{
					name: "id",
					type: expect.stringMatching(/int/i),
					nullable: false,
					default: null,
				},
				{
					name: "name",
					type: expect.stringMatching(/char/i),
					nullable: false,
					default: null,
				},
				{
					name: "email",
					type: expect.stringMatching(/char.*255/i),
					nullable: false,
					default: null,
				},
				{
					name: "created_at",
					type: expect.stringMatching(/time/i),
					nullable: false,
					default: null,
				},
			]);
			expect(table("products").columns).toContainEqual({
				name: "price",
				type: expect.stringMatching(/(numeric|decimal).*10.*2/i),
				nullable: false,
				default: null,
			});
		});

		it("lists the columns of a view", () => {
			expect(
				table("order_totals").columns.map((column) => column.name),
			).toEqual(["order_id", "customer_id", "total"]);
		});

		it("reports primary keys", () => {
			expect(table("orders").primaryKey).toEqual(["id"]);
			expect(table("order_totals").primaryKey).toEqual([]);
		});

		it("reports indexes other than the primary key", () => {
			expect(table("customers").indexes).toContainEqual({
				name: "customers_email_key",
				columns: ["email"],
				unique: true,
			});
			expect(table("orders").indexes).toEqual(
				expect.arrayContaining([
					{
						name: "orders_customer_id_idx",
						columns: ["customer_id"],
						unique: false,
					},
					{
						name: "orders_created_at_idx",
						columns: ["created_at"],
						unique: false,
					},
				]),
			);
			expect(table("orders").indexes).not.toContainEqual(
				expect.objectContaining({ columns: ["id"] }),
			);
		});

		it("reports foreign keys with the referenced columns", () => {
			const schema = schemaOf("order_items");

			expect(table("order_items").foreignKeys).toEqual(
				expect.arrayContaining([
					{
						name: "order_items_order_id_fkey",
						columns: ["order_id"],
						references: { schema, table: "orders", columns: ["id"] },
					},
					{
						name: "order_items_product_id_fkey",
						columns: ["product_id"],
						references: { schema, table: "products", columns: ["id"] },
					},
				]),
			);
		});

		describe("readPage", () => {
			const orders = () => ({
				schema: schemaOf("orders") ?? "",
				name: "orders",
			});
			const ids = (rows: unknown[][]) => rows.map((row) => Number(row[0]));

			it("reads a page of rows as arrays, with column names, types and kinds", async () => {
				const page = await driver.readPage(orders(), {
					limit: 3,
					offset: 0,
					orderBy: [{ column: "id", direction: "asc" }],
				});

				expect(page.columns).toEqual([
					{ name: "id", type: expect.stringMatching(/int/i), kind: "number" },
					{
						name: "customer_id",
						type: expect.stringMatching(/int/i),
						kind: "number",
					},
					{
						name: "status",
						type: expect.stringMatching(/char/i),
						kind: "text",
					},
					{
						name: "created_at",
						type: expect.stringMatching(/time/i),
						kind: "datetime",
					},
				]);
				expect(page.rows[0]).toEqual([
					1,
					8,
					"paid",
					expect.stringMatching(/^2024-01-02T01:00:00/),
				]);
				expect(ids(page.rows)).toEqual([1, 2, 3]);
				expect(page.truncated).toBe(true);
			});

			it("reads the last page, then nothing", async () => {
				const sort = [{ column: "id", direction: "asc" } as const];

				const last = await driver.readPage(orders(), {
					limit: 10,
					offset: 9995,
					orderBy: sort,
				});
				const after = await driver.readPage(orders(), {
					limit: 10,
					offset: 10000,
					orderBy: sort,
				});

				expect(ids(last.rows)).toEqual([9996, 9997, 9998, 9999, 10000]);
				expect(last.truncated).toBe(false);
				expect(after).toEqual(
					expect.objectContaining({ rows: [], truncated: false }),
				);
			});

			it("sorts by several columns", async () => {
				const page = await driver.readPage(orders(), {
					limit: 2,
					offset: 0,
					orderBy: [
						{ column: "status", direction: "desc" },
						{ column: "id", direction: "desc" },
					],
				});

				expect(page.rows.map((row) => [row[2], Number(row[0])])).toEqual([
					["shipped", 9998],
					["shipped", 9994],
				]);
			});

			it("filters with comparisons and AND", async () => {
				const page = await driver.readPage(orders(), {
					limit: 10,
					offset: 0,
					orderBy: [{ column: "id", direction: "asc" }],
					filters: [
						{ column: "status", operator: "eq", value: "paid" },
						{ column: "id", operator: "lte", value: 10 },
					],
				});

				expect(ids(page.rows)).toEqual([1, 5, 9]);
			});

			it("filters with LIKE and null checks", async () => {
				const customers = {
					schema: schemaOf("customers") ?? "",
					name: "customers",
				};

				const like = await driver.readPage(customers, {
					limit: 10,
					offset: 0,
					filters: [
						{ column: "email", operator: "like", value: "customer1@%" },
					],
				});
				const none = await driver.readPage(customers, {
					limit: 10,
					offset: 0,
					filters: [{ column: "created_at", operator: "is-null" }],
				});

				expect(ids(like.rows)).toEqual([1]);
				expect(none.rows).toEqual([]);
			});
		});

		describe("execute", () => {
			const limits = { maxRows: 100, timeoutMs: 10_000 };

			it("returns the rows of a query with column names, types and kinds", async () => {
				const result = await driver.execute(
					"SELECT id, name FROM categories ORDER BY id",
					limits,
				);

				expect(result.columns).toEqual([
					{ name: "id", type: expect.stringMatching(/int/i), kind: "number" },
					{ name: "name", type: expect.stringMatching(/char/i), kind: "text" },
				]);
				expect(result.rows).toHaveLength(20);
				expect(result.rows[0]).toEqual([1, "Category 1"]);
				expect(result.truncated).toBe(false);
			});

			it("stops at maxRows and says the result is truncated", async () => {
				const result = await driver.execute(
					"SELECT id FROM orders ORDER BY id",
					{
						...limits,
						maxRows: 50,
					},
				);

				expect(result.rows).toHaveLength(50);
				expect(result.rows.at(-1)).toEqual([50]);
				expect(result.truncated).toBe(true);
			});

			it("serializes exact decimals as strings and timestamps in ISO 8601", async () => {
				const result = await driver.execute(
					"SELECT p.price, c.created_at FROM products p JOIN customers c ON c.id = p.id WHERE p.id = 1",
					limits,
				);

				expect(result.columns.map((column) => column.kind)).toEqual([
					"decimal",
					"datetime",
				]);
				expect(result.rows).toEqual([
					["1.37", expect.stringMatching(/^2024-01-02T00:00:00/)],
				]);
			});

			it.each([
				"INSERT INTO categories (id, name) VALUES (999, 'Written')",
				"UPDATE categories SET name = 'Written' WHERE id = 1",
				"DELETE FROM order_items",
			])("refuses the write %s with the read-only code", async (sql) => {
				await expect(driver.execute(sql, limits)).rejects.toMatchObject({
					name: "DriverError",
					code: "read-only",
				});
				const [[count]] = (
					await driver.execute("SELECT COUNT(*) FROM categories", limits)
				).rows as [[unknown]];
				expect(Number(count)).toBe(20);
			});

			it("cancels a statement that runs past the timeout", async () => {
				await expect(
					driver.execute(
						fixture.slowStatement ??
							"SELECT COUNT(*) FROM order_items a CROSS JOIN order_items b",
						{ ...limits, timeoutMs: 200 },
					),
				).rejects.toMatchObject({ code: "timeout" });
				await expect(
					driver.execute("SELECT id FROM categories WHERE id = 1", limits),
				).resolves.toMatchObject({ rows: [[1]] });
			});

			it("reports a syntax error with the syntax code", async () => {
				await expect(driver.execute("SELEC 1", limits)).rejects.toMatchObject({
					code: "syntax",
				});
			});

			it("runs one statement per call", async () => {
				await expect(
					driver.execute("SELECT 1; SELECT 2", limits),
				).rejects.toMatchObject({ name: "DriverError" });
			});
		});
	});
}
