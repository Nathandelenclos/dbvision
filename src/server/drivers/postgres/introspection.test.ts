import { describe, expect, it } from "vitest";
import { assembleStructure } from "./introspection.ts";

describe("assembleStructure", () => {
	it("nests tables, columns, keys and indexes under their schema", () => {
		const structure = assembleStructure({
			schemas: [{ name: "public" }, { name: "empty" }],
			tables: [
				{ schema: "public", name: "orders", kind: "base table", reltuples: 10 },
				{ schema: "public", name: "order_totals", kind: "view", reltuples: -1 },
			],
			columns: [
				{
					schema: "public",
					table: "orders",
					name: "id",
					type: "integer",
					nullable: false,
					default: "nextval('orders_id_seq'::regclass)",
				},
				{
					schema: "public",
					table: "order_totals",
					name: "total",
					type: "numeric",
					nullable: true,
					default: null,
				},
			],
			indexes: [
				{
					schema: "public",
					table: "orders",
					name: "orders_pkey",
					columns: ["id"],
					unique: true,
					primary: true,
				},
				{
					schema: "public",
					table: "orders",
					name: "orders_customer_id_idx",
					columns: ["customer_id"],
					unique: false,
					primary: false,
				},
			],
			foreignKeys: [
				{
					schema: "public",
					table: "orders",
					name: "orders_customer_id_fkey",
					columns: ["customer_id"],
					referencedSchema: "public",
					referencedTable: "customers",
					referencedColumns: ["id"],
				},
			],
		});

		expect(structure).toEqual({
			schemas: [
				{
					name: "public",
					tables: [
						{
							name: "orders",
							kind: "base table",
							estimatedRows: 10,
							columns: [
								{
									name: "id",
									type: "integer",
									nullable: false,
									default: "nextval('orders_id_seq'::regclass)",
								},
							],
							primaryKey: ["id"],
							indexes: [
								{
									name: "orders_customer_id_idx",
									columns: ["customer_id"],
									unique: false,
								},
							],
							foreignKeys: [
								{
									name: "orders_customer_id_fkey",
									columns: ["customer_id"],
									references: {
										schema: "public",
										table: "customers",
										columns: ["id"],
									},
								},
							],
						},
						{
							name: "order_totals",
							kind: "view",
							estimatedRows: null,
							columns: [
								{
									name: "total",
									type: "numeric",
									nullable: true,
									default: null,
								},
							],
							primaryKey: [],
							indexes: [],
							foreignKeys: [],
						},
					],
				},
				{ name: "empty", tables: [] },
			],
		});
	});

	it.each([
		["base table", 42, 42],
		["base table", 0, 0],
		["base table", -1, null],
		["base table", 41.6, 42],
		["base table", 0.4, 0],
		["base table", 3e12, 3e12],
		["base table", Number.NaN, null],
		["base table", Number.POSITIVE_INFINITY, null],
		["view", 42, null],
	] as const)(
		"reports the estimate for a %s with reltuples %i as %s",
		(kind, reltuples, estimatedRows) => {
			const structure = assembleStructure({
				schemas: [{ name: "public" }],
				tables: [{ schema: "public", name: "orders", kind, reltuples }],
				columns: [],
				indexes: [],
				foreignKeys: [],
			});

			expect(structure.schemas[0]?.tables[0]?.estimatedRows).toBe(
				estimatedRows,
			);
		},
	);

	it("ignores rows of a table it was not given", () => {
		const structure = assembleStructure({
			schemas: [{ name: "public" }],
			tables: [],
			columns: [
				{
					schema: "public",
					table: "gone",
					name: "id",
					type: "integer",
					nullable: false,
					default: null,
				},
			],
			indexes: [],
			foreignKeys: [],
		});

		expect(structure).toEqual({ schemas: [{ name: "public", tables: [] }] });
	});
});
