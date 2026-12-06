import { expect, it, vi } from "vitest";
import type {
	ResultSet,
	Table,
} from "../../../target-databases/domain/port.ts";
import { readRows } from "./read-rows.ts";

const table: Table = {
	name: "items/2026",
	kind: "view",
	estimatedRows: null,
	columns: [{ name: "item name", type: "text", nullable: true, default: null }],
	primaryKey: [],
	indexes: [],
	foreignKeys: [],
};
const input = {
	userId: "owner",
	connectionId: "shop",
	schema: "sales data",
	table: table.name,
	limit: 1,
	offset: 2,
};

function setup(truncated = true) {
	const page: ResultSet = {
		columns: [{ name: "item name", type: "text", kind: "text" }],
		rows: [["blue"]],
		truncated,
	};
	const readPage = vi.fn(async () => page);
	const getStructureWithDriver = vi.fn(async () => ({
		structure: { schemas: [{ name: input.schema, tables: [table] }] },
		driver: { readPage },
	}));
	return { readPage, getStructureWithDriver };
}

it.each([true, false])(
	"forwards structured terms and reports hasMore=%s",
	async (hasMore) => {
		const deps = setup(hasMore);
		const terms = {
			orderBy: [{ column: "item name", direction: "desc" }],
			filters: [
				{ column: "item name", operator: "like", value: "  O'Reilly%  " },
			],
		} satisfies Pick<Parameters<typeof readRows>[1], "orderBy" | "filters">;

		await expect(readRows(deps, { ...input, ...terms })).resolves.toEqual({
			columns: [{ name: "item name", type: "text", kind: "text" }],
			rows: [["blue"]],
			hasMore,
		});
		expect(deps.getStructureWithDriver).toHaveBeenCalledWith({
			userId: "owner",
			connectionId: "shop",
		});
		expect(deps.readPage).toHaveBeenCalledWith(
			{ schema: "sales data", name: table.name },
			{ limit: 1, offset: 2, ...terms },
			table,
		);
	},
);

it.each([
	[{ schema: "missing" }, "table-not-found"],
	[{ table: "missing" }, "table-not-found"],
	[{ orderBy: [{ column: "Item name", direction: "asc" }] }, "unknown-column"],
	[{ filters: [{ column: "missing", operator: "is-null" }] }, "unknown-column"],
] satisfies [Partial<Parameters<typeof readRows>[1]>, string][])(
	"rejects identifiers absent from the table structure (%j)",
	async (changes, error) => {
		const deps = setup();
		await expect(readRows(deps, { ...input, ...changes })).resolves.toEqual({
			error,
		});
		expect(deps.readPage).not.toHaveBeenCalled();
	},
);

it.each([
	[500, 100],
	[20, 20],
])(
	"reads a page of %i rows as %i on an instance that caps pages at 100",
	async (limit, read) => {
		const deps = setup();

		await readRows(
			{ ...deps, pageCaps: { maxRows: 100, timeoutMs: 2000 } },
			{ ...input, limit },
		);

		expect(deps.readPage).toHaveBeenCalledWith(
			expect.anything(),
			{ limit: read, offset: 2, timeoutMs: 2000 },
			table,
		);
	},
);
