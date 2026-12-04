import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
	DatabaseDriver,
	DatabaseStructure,
	DriverFactory,
	Table,
} from "../drivers/port.ts";
import {
	type Engine,
	type SampleDatabase,
	startSampleDatabase,
} from "./databases.ts";

/**
 * Behavior every DatabaseDriver adapter must have (ADR-0010), checked against the sample
 * shop database of dev/seed. Each adapter runs it from its `*.integration.test.ts`.
 * Type names differ between engines, so types are matched loosely.
 */
export function describeDriverContract(
	engine: Engine,
	createDriver: DriverFactory,
) {
	describe(`${engine} driver contract`, () => {
		let database: SampleDatabase;
		let driver: DatabaseDriver;
		let structure: DatabaseStructure;

		beforeAll(async () => {
			database = await startSampleDatabase(engine);
			driver = createDriver(database.config);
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

		it("rejects a wrong password with the auth code", async () => {
			const wrong = createDriver({ ...database.config, password: "wrong" });
			try {
				await expect(wrong.test()).rejects.toMatchObject({
					name: "DriverError",
					code: "auth",
				});
			} finally {
				await wrong.close();
			}
		});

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
	});
}
