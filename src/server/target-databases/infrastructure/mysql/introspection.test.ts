import type { PoolConnection } from "mysql2/promise";
import { expect, it, vi } from "vitest";
import {
	assembleStructure,
	type CatalogRows,
	readCatalog,
} from "./introspection.ts";

it("maps one schema, composite keys, a column default and a view", () => {
	const catalog = {
		schema: "shop",
		tables: [
			{ name: "items", tableType: "BASE TABLE", rowEstimate: "25" },
			{ name: "total", tableType: "VIEW", rowEstimate: 1 },
		],
		columns: [
			{
				tableName: "items",
				name: "year",
				type: "int unsigned",
				isNullable: "YES",
				defaultValue: "2024",
			},
			{
				tableName: "items",
				name: "id",
				type: "bigint",
				isNullable: "NO",
				defaultValue: null,
			},
		],
		indexes: [
			{ tableName: "items", name: "PRIMARY", columnName: "id", nonUnique: 0 },
			{ tableName: "items", name: "PRIMARY", columnName: "year", nonUnique: 0 },
			{
				tableName: "items",
				name: "fk_idx",
				columnName: "year",
				nonUnique: "1",
			},
			{
				tableName: "items",
				name: "expression_idx",
				columnName: "year",
				nonUnique: 1,
			},
			{
				tableName: "items",
				name: "expression_idx",
				columnName: null,
				nonUnique: 1,
			},
		],
		foreignKeys: [
			{
				tableName: "items",
				name: "fk",
				columnName: "year",
				referencedSchema: "other",
				referencedTable: "orders",
				referencedColumn: "period",
			},
			{
				tableName: "items",
				name: "fk",
				columnName: "id",
				referencedSchema: "other",
				referencedTable: "orders",
				referencedColumn: "order_id",
			},
		],
	} as CatalogRows;
	const [schema] = assembleStructure(catalog).schemas;
	expect(schema?.name).toBe("shop");
	expect(schema?.tables).toEqual([
		{
			name: "items",
			kind: "base table",
			estimatedRows: 25,
			columns: [
				{ name: "year", type: "int unsigned", nullable: true, default: "2024" },
				{ name: "id", type: "bigint", nullable: false, default: null },
			],
			primaryKey: ["id", "year"],
			indexes: [{ name: "fk_idx", columns: ["year"], unique: false }],
			foreignKeys: [
				{
					name: "fk",
					columns: ["year", "id"],
					references: {
						schema: "other",
						table: "orders",
						columns: ["period", "order_id"],
					},
				},
			],
		},
		{
			name: "total",
			kind: "view",
			estimatedRows: null,
			columns: [],
			primaryKey: [],
			indexes: [],
			foreignKeys: [],
		},
	]);
});

it("reads the catalog on one connection with a read-only snapshot", async () => {
	const query = vi.fn().mockResolvedValue([[]]);
	query
		.mockResolvedValueOnce([[]])
		.mockResolvedValueOnce([[]])
		.mockResolvedValueOnce([[{ name: "shop" }]]);
	const rollback = vi.fn().mockResolvedValue(undefined);
	const catalog = await readCatalog({
		query,
		rollback,
	} as unknown as PoolConnection);
	expect(query).toHaveBeenNthCalledWith(
		1,
		"SET TRANSACTION ISOLATION LEVEL REPEATABLE READ",
	);
	expect(query).toHaveBeenNthCalledWith(
		2,
		"START TRANSACTION READ ONLY, WITH CONSISTENT SNAPSHOT",
	);
	expect(query.mock.calls.slice(3).map(([sql]) => sql)).toEqual(
		Array(4).fill(expect.stringContaining("TABLE_SCHEMA = DATABASE()")),
	);
	expect(rollback).toHaveBeenCalledOnce();
	expect(catalog.schema).toBe("shop");
});
