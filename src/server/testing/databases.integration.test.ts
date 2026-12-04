import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	type ConnectionConfig,
	engines,
	query,
	type SampleDatabase,
	startSampleDatabase,
} from "./databases.ts";

const expectedRowCounts = {
	categories: 20,
	customers: 2000,
	products: 500,
	orders: 10000,
	order_items: 30000,
	order_totals: 10000,
};

const expectedForeignKeys = [
	"order_items_order_id_fkey",
	"order_items_product_id_fkey",
	"orders_customer_id_fkey",
	"products_category_id_fkey",
];

const currentSchema = {
	postgres: "current_schema()",
	mysql: "DATABASE()",
	mssql: "SCHEMA_NAME()",
} as const;

async function countRows(config: ConnectionConfig, table: string) {
	const [row] = await query(config, `SELECT COUNT(*) AS count FROM ${table}`);
	return Number(row?.count);
}

async function foreignKeys(config: ConnectionConfig) {
	const rows = await query(
		config,
		`SELECT constraint_name AS name FROM information_schema.table_constraints
		 WHERE constraint_type = 'FOREIGN KEY' AND table_schema = ${currentSchema[config.engine]}`,
	);
	return rows.map((row) => row.name).sort();
}

describe.each(engines)("%s sample database", (engine) => {
	let database: SampleDatabase;

	beforeAll(async () => {
		database = await startSampleDatabase(engine);
	});

	afterAll(async () => {
		await database?.stop();
	});

	it.each(Object.entries(expectedRowCounts))(
		"%s has %i rows",
		async (table, count) => {
			expect(await countRows(database.config, table)).toBe(count);
		},
	);

	it("has the foreign keys between the shop tables", async () => {
		expect(await foreignKeys(database.config)).toEqual(expectedForeignKeys);
	});
});
