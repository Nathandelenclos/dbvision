import { expect, it, vi } from "vitest";
import type { Table } from "../../../target-databases/domain/port.ts";
import { getDiagram } from "./get-diagram.ts";

const scope = { userId: "owner", connectionId: "shop" };
const table: Table = {
	name: "items",
	kind: "base table",
	estimatedRows: 10,
	columns: [
		{ name: "id", type: "integer", nullable: false, default: "0" },
		{ name: "tenant", type: "text", nullable: true, default: null },
	],
	primaryKey: ["id"],
	indexes: [],
	foreignKeys: [],
};
const self = {
	name: "self",
	columns: ["id"],
	references: { schema: "sales / 2026", table: "items", columns: ["id"] },
};
const cross = {
	name: "composite",
	columns: ["tenant", "id"],
	references: {
		schema: "archive",
		table: "items",
		columns: ["region", "item_id"],
	},
};
const missing = {
	...cross,
	name: "missing",
	references: { ...cross.references, table: "hidden" },
};
const structure = {
	schemas: [
		{
			name: "sales / 2026",
			tables: [{ ...table, foreignKeys: [self, cross, missing] }],
		},
		{
			name: "archive",
			tables: [
				{ ...table, kind: "view" as const, columns: [], primaryKey: [] },
			],
		},
		{ name: "empty", tables: [] },
	],
};

const salesTable = {
	schema: "sales / 2026",
	name: "items",
	kind: "base table",
	columns: [
		{ name: "id", type: "integer", primaryKey: true },
		{ name: "tenant", type: "text", primaryKey: false },
	],
};
const selfRelation = {
	name: self.name,
	from: { schema: salesTable.schema, table: salesTable.name, columns: ["id"] },
	to: self.references,
};

it("projects tables and complete foreign keys, including cross-schema and self-references", async () => {
	const getStructure = vi.fn(async () => structure);

	expect(await getDiagram({ getStructure }, scope)).toEqual({
		tables: [
			salesTable,
			{ schema: "archive", name: "items", kind: "view", columns: [] },
		],
		relations: [
			selfRelation,
			{
				name: cross.name,
				from: {
					schema: salesTable.schema,
					table: salesTable.name,
					columns: ["tenant", "id"],
				},
				to: cross.references,
			},
		],
	});
	expect(getStructure).toHaveBeenCalledExactlyOnceWith(scope);
});

it("limits relations to the selected schema even when table names match across schemas", async () => {
	const queries = { getStructure: async () => structure };
	expect(
		await getDiagram(queries, { ...scope, schema: salesTable.schema }),
	).toEqual({
		tables: [salesTable],
		relations: [selfRelation],
	});
	expect(await getDiagram(queries, { ...scope, schema: "empty" })).toEqual({
		tables: [],
		relations: [],
	});
	expect(await getDiagram(queries, { ...scope, schema: "missing" })).toBeNull();
	expect(
		await getDiagram({ getStructure: async () => undefined }, scope),
	).toBeUndefined();
});
