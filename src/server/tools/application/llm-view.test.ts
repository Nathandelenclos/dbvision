import { expect, it } from "vitest";
import { toLlmView } from "./llm-view.ts";

const modes = ["schema", "samples", "results"] as const;
const rows = Array.from({ length: 25 }, (_, index) => [index]);
const columns = [{ name: "id", type: "integer", kind: "number" as const }];
const result = {
	ok: true,
	value: { columns, rows, truncated: false },
} as const;

it.each(modes)("preserves all schema tool results in %s mode", (mode) => {
	const connections = {
		ok: true,
		value: [{ id: "db", name: "Shop", engine: "sqlite" }],
	} as const;
	const tables = {
		ok: true,
		value: [{ schema: "main", name: "items", kind: "base table" as const }],
	} as const;
	const table = {
		ok: true,
		value: { columns: [], primaryKey: [], indexes: [], foreignKeys: [] },
	} as const;
	expect(toLlmView("list_connections", connections, mode)).toBe(connections);
	expect(toLlmView("list_tables", tables, mode)).toBe(tables);
	expect(toLlmView("describe_table", table, mode)).toBe(table);
});

it("refuses samples and returns only query metadata in schema mode", () => {
	expect(toLlmView("sample_rows", result, "schema")).toMatchObject({
		ok: false,
		error: { code: "data-mode-forbids-rows" },
	});
	expect(toLlmView("run_query", result, "schema")).toEqual({
		ok: true,
		value: { columns, rowCount: 25, truncated: false },
	});
});

it.each(["samples", "results"] as const)(
	"shows at most 20 sample rows in %s mode",
	(mode) => {
		expect(toLlmView("sample_rows", result, mode)).toEqual({
			ok: true,
			value: { columns, rows: rows.slice(0, 20), truncated: true },
		});
	},
);

it("caps query rows in samples mode and preserves them in results mode", () => {
	expect(toLlmView("run_query", result, "samples")).toEqual({
		ok: true,
		value: { columns, rows: rows.slice(0, 20), truncated: true },
	});
	expect(toLlmView("run_query", result, "results")).toBe(result);
});

it.each(modes)(
	"handles zero rows and preserves existing truncation in %s mode",
	(mode) => {
		const empty = {
			ok: true as const,
			value: { columns, rows: [], truncated: true },
		};
		expect(toLlmView("run_query", empty, mode)).toEqual(
			mode === "schema"
				? { ok: true, value: { columns, rowCount: 0, truncated: true } }
				: empty,
		);
		if (mode !== "schema")
			expect(toLlmView("sample_rows", empty, mode)).toEqual(empty);
	},
);

it("preserves a failed tool result", () => {
	const failure = {
		ok: false,
		error: { code: "permission", message: "Denied" },
	} as const;
	expect(toLlmView("run_query", failure, "schema")).toBe(failure);
});
