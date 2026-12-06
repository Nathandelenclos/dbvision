import { expect, it, vi } from "vitest";
import type { Table } from "../../../target-databases/domain/port.ts";
import { getStructureSummary, getTableDetail } from "./structure.ts";

const connection = { userId: "owner", connectionId: "shop" };
const table = {
	name: "items/2026",
	kind: "base table",
	columns: [{ name: "id", type: "integer", nullable: false, default: null }],
	indexes: [],
	primaryKey: ["id"],
	foreignKeys: [],
	estimatedRows: 100,
} satisfies Table;
const view = {
	...table,
	name: "recent",
	kind: "view",
	estimatedRows: null,
} satisfies Table;
const schema = "sales.data";

it("returns only table names, kinds and row estimates grouped by schema", async () => {
	const getStructure = vi.fn(async () => ({
		schemas: [{ name: schema, tables: [table, view] }],
	}));

	await expect(
		getStructureSummary({ getStructure }, connection),
	).resolves.toEqual({
		schemas: [
			{
				name: schema,
				tables: [
					{ name: table.name, kind: table.kind, estimatedRows: 100 },
					{ name: view.name, kind: view.kind, estimatedRows: null },
				],
			},
		],
	});
	expect(getStructure).toHaveBeenCalledExactlyOnceWith(connection);
});

it("returns the detail for an exact schema and table name", async () => {
	const getStructure = vi.fn(async () => ({
		schemas: [
			{ name: "other", tables: [{ ...table, estimatedRows: 0 }] },
			{ name: schema, tables: [table] },
		],
	}));

	await expect(
		getTableDetail(
			{ getStructure },
			{
				...connection,
				schema,
				table: table.name,
			},
		),
	).resolves.toEqual(table);
	expect(getStructure).toHaveBeenCalledExactlyOnceWith(connection);
});
