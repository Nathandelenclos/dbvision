import sql from "mssql";
import { expect, it, vi } from "vitest";
import { readStructure } from "./introspection.ts";

it("nests ordered catalog rows under the visible table and view", async () => {
	const pool = new sql.ConnectionPool({ server: "unused" });
	const request = new sql.Request(pool);
	vi.spyOn(pool, "request").mockReturnValue(request);
	const table = { schema: "dbo", table: "purchases" };
	const recordsets = [
		[{ name: "dbo" }],
		[
			{ ...table, kind: "base table", estimatedRows: 12 },
			{ ...table, table: "totals", kind: "view", estimatedRows: null },
			{
				...table,
				schema: "db_datareader",
				kind: "base table",
				estimatedRows: 0,
			},
		],
		[
			{
				...table,
				name: "buyer",
				type: "nvarchar(255)",
				nullable: false,
				default: null,
			},
			{
				...table,
				name: "total",
				type: "decimal(10,2)",
				nullable: true,
				default: "((0))",
			},
		],
		[
			{ ...table, name: "pk", primary: true, column: "buyer" },
			{ ...table, name: "pk", primary: true, column: "total" },
			{ ...table, name: "ix", primary: false, unique: true, column: "total" },
			{ ...table, name: "ix", primary: false, unique: true, column: "buyer" },
		],
		["buyer", "total"].map((column) => ({
			...table,
			name: "fk",
			column,
			referencedSchema: "accounts",
			referencedTable: "summary",
			referencedColumn: column,
		})),
	];
	vi.spyOn(request, "batch").mockImplementation(async () => ({ recordsets }));
	await expect(readStructure(pool)).resolves.toEqual({
		schemas: [
			{
				name: "dbo",
				tables: [
					{
						name: "purchases",
						kind: "base table",
						estimatedRows: 12,
						columns: [
							{
								name: "buyer",
								type: "nvarchar(255)",
								nullable: false,
								default: null,
							},
							{
								name: "total",
								type: "decimal(10,2)",
								nullable: true,
								default: "((0))",
							},
						],
						primaryKey: ["buyer", "total"],
						indexes: [
							{ name: "ix", unique: true, columns: ["total", "buyer"] },
						],
						foreignKeys: [
							{
								name: "fk",
								columns: ["buyer", "total"],
								references: {
									schema: "accounts",
									table: "summary",
									columns: ["buyer", "total"],
								},
							},
						],
					},
					{
						name: "totals",
						kind: "view",
						estimatedRows: null,
						columns: [],
						primaryKey: [],
						indexes: [],
						foreignKeys: [],
					},
				],
			},
		],
	});
});
