import { expect, it, vi } from "vitest";
import { queryLimits } from "../../query/application/index.ts";
import { DriverError } from "../../target-databases/domain/port.ts";
import { runTool, toolCatalog } from "./catalog.ts";
import type { ToolConnections, ToolContext } from "./context.ts";

const connection = { id: "db", name: "Sales", engine: "postgres" };
const tableRef = { connectionId: "db", schema: "sales", table: "orders" };
const query = { connectionId: "db", sql: "SELECT id FROM orders" };
const result = {
	columns: [{ name: "id", type: "integer", kind: "number" as const }],
	rows: [[1]],
	truncated: false,
};
const dataTools = [
	{ name: "sample_rows", input: tableRef, read: "sampleRows", limit: "limit" },
	{ name: "run_query", input: query, read: "runQuery", limit: "maxRows" },
] as const;
const tables = [
	{ schema: "sales", name: "orders", kind: "base table" },
	{ schema: "analytics", name: "daily", kind: "view" },
] as const;
const detail = {
	columns: [{ name: "id", type: "integer", nullable: false, default: null }],
	primaryKey: ["id"],
	indexes: [],
	foreignKeys: [],
};

function fixture(assistant = false) {
	const connections = {
		aiDataMode: vi.fn<ToolConnections["aiDataMode"]>(
			async ({ userId, connectionId }) =>
				userId === "owner" && connectionId === "db" ? "results" : undefined,
		),
		list: vi.fn<ToolConnections["list"]>(async ({ userId }) =>
			userId === "owner" ? [{ ...connection, hasPassword: true }] : [],
		),
		listTables: vi.fn<ToolConnections["listTables"]>(async (scope) =>
			scope.userId === "owner" && scope.connectionId === "db"
				? [...tables]
				: undefined,
		),
		describeTable: vi.fn<ToolConnections["describeTable"]>(async (scope) => {
			if (scope.userId !== "owner" || scope.connectionId !== "db")
				return undefined;
			return scope.schema === "sales" && scope.table === "orders"
				? detail
				: null;
		}),
		sampleRows: vi.fn<ToolConnections["sampleRows"]>(async () => result),
		runQuery: vi.fn<ToolConnections["runQuery"]>(async () => result),
	};
	const context: ToolContext = {
		userId: "owner",
		connections,
		...(assistant
			? { origin: "assistant" }
			: { origin: "mcp", clientId: "client" }),
	};
	const run = (name: string, input: unknown, userId = context.userId) =>
		runTool(name, input, { ...context, userId });
	return { connections, context, run };
}

it("exposes the schema and data tools", () => {
	expect(toolCatalog.map(({ name }) => name)).toEqual([
		"list_connections",
		"list_tables",
		"describe_table",
		"sample_rows",
		"run_query",
	]);
});

it("lists only the caller's connection ids, names and engines", async () => {
	const { run } = fixture();
	expect(await run("list_connections", {})).toEqual({
		ok: true,
		value: [connection],
	});
	expect(await run("list_connections", {}, "other")).toEqual({
		ok: true,
		value: [],
	});
});

it("hands the verified actor to the connections port, so DBV-18 can narrow per client", async () => {
	const { connections, run } = fixture();
	await run("list_connections", {});
	expect(connections.list).toHaveBeenCalledWith({
		userId: "owner",
		origin: "mcp",
		clientId: "client",
	});
});

it.each([
	[undefined, tables],
	["analytics", [tables[1]]],
	["missing", []],
])("lists tables and views filtered by schema %s", async (schema, value) => {
	const { run } = fixture();
	expect(await run("list_tables", { connectionId: "db", schema })).toEqual({
		ok: true,
		value,
	});
});

it("describes a table's columns, primary key, indexes and foreign keys", async () => {
	expect(await fixture().run("describe_table", tableRef)).toEqual({
		ok: true,
		value: detail,
	});
});

it.each([
	{ ...tableRef, table: "missing" },
	{ ...tableRef, schema: "missing" },
])("reports a missing schema or table as table-not-found", async (input) => {
	expect(await fixture().run("describe_table", input)).toEqual({
		ok: false,
		error: { code: "table-not-found", message: "Table not found" },
	});
});

it.each([
	["list_connections", { userId: "other" }],
	["list_tables", { connectionId: 1 }],
	["list_tables", { connectionId: "db", schema: "" }],
	["describe_table", { connectionId: "db", schema: "sales" }],
	["describe_table", { ...tableRef, origin: "explorer" }],
	["sample_rows", { ...tableRef, schema: "" }],
	["sample_rows", { ...tableRef, limit: 0 }],
	["sample_rows", { ...tableRef, limit: 101 }],
	["sample_rows", { ...tableRef, userId: "other" }],
	["run_query", { ...query, sql: "  " }],
	["run_query", { ...query, sql: "SELECT 1\0" }],
	["run_query", { ...query, sql: "x".repeat(queryLimits.bodyBytes + 1) }],
	["run_query", { ...query, maxRows: 0 }],
	["run_query", { ...query, maxRows: 101 }],
	["run_query", { ...query, maxRows: 1.5 }],
	["run_query", { ...query, clientId: "unverified" }],
	["unknown_tool", {}],
])(
	"%s rejects invalid input before opening a connection",
	async (name, input) => {
		const { connections, run } = fixture();
		expect(await run(name, input)).toMatchObject({
			ok: false,
			error: { code: "invalid-input" },
		});
		for (const read of Object.values(connections))
			expect(read).not.toHaveBeenCalled();
	},
);

it("validates direct execution through the catalog too", async () => {
	const { connections, context } = fixture();
	expect(
		await toolCatalog[0].execute({ userId: "other" }, context),
	).toMatchObject({
		ok: false,
		error: { code: "invalid-input" },
	});
	expect(connections.list).not.toHaveBeenCalled();
});

it.each([
	["list_tables", { connectionId: "db" }],
	["describe_table", tableRef],
])("%s treats another user's connection as missing", async (name, input) => {
	expect(await fixture().run(name, input, "other")).toEqual({
		ok: false,
		error: { code: "connection-not-found", message: "Connection not found" },
	});
});

it("returns the public driver code and safe message without engine details", async () => {
	const { connections, run } = fixture();
	connections.listTables.mockRejectedValueOnce(
		new DriverError("auth", "private driver detail"),
	);
	expect(await run("list_tables", { connectionId: "db" })).toEqual({
		ok: false,
		error: { code: "auth", message: "Database authentication failed." },
	});
});

it("lets unexpected errors propagate", async () => {
	const { connections, run } = fixture();
	const failure = new Error("unexpected failure");
	connections.describeTable.mockRejectedValueOnce(failure);
	await expect(run("describe_table", tableRef)).rejects.toBe(failure);
});

it.each(dataTools)(
	"$name returns columns and rows",
	async ({ name, input }) => {
		expect(await fixture().run(name, input)).toEqual({
			ok: true,
			value: result,
		});
	},
);

it.each(dataTools)(
	"$name returns at most 100 rows",
	async ({ name, input, read, limit }) => {
		const { connections, run } = fixture(true);
		const rows = Array.from({ length: 101 }, (_, index) => [index]);
		connections[read].mockResolvedValueOnce({ ...result, rows });
		expect(await run(name, { ...input, [limit]: 100 })).toEqual({
			ok: true,
			value: { ...result, rows: rows.slice(0, 100), truncated: true },
		});
	},
);

it.each([false, true])(
	"refuses sampling in schema mode (assistant: %s)",
	async (assistant) => {
		const { connections, run } = fixture(assistant);
		connections.aiDataMode.mockResolvedValueOnce("schema");
		expect(await run("sample_rows", tableRef)).toMatchObject({
			ok: false,
			error: { code: "data-mode-forbids-rows" },
		});
		expect(connections.sampleRows).not.toHaveBeenCalled();
	},
);

it("returns query metadata directly from the catalog to MCP in schema mode", async () => {
	const { connections, context } = fixture();
	connections.aiDataMode.mockResolvedValueOnce("schema");
	const tool = toolCatalog.find(({ name }) => name === "run_query");
	expect(await tool?.execute(query, context)).toEqual({
		ok: true,
		value: { columns: result.columns, rowCount: 1, truncated: false },
	});
});

it("keeps full results for the assistant UI in schema mode", async () => {
	const { connections, run } = fixture(true);
	connections.aiDataMode.mockResolvedValueOnce("schema");
	expect(await run("run_query", query)).toEqual({ ok: true, value: result });
});

it("applies a stricter MCP sampling policy when it changes during the read", async () => {
	const { connections, run } = fixture();
	connections.aiDataMode
		.mockResolvedValueOnce("results")
		.mockResolvedValueOnce("schema");
	expect(await run("sample_rows", tableRef)).toMatchObject({
		ok: false,
		error: { code: "data-mode-forbids-rows" },
	});
	expect(connections.sampleRows).toHaveBeenCalledOnce();
});

it.each(dataTools)(
	"$name stops at exactly 64 KiB of serialized rows",
	async ({ name, input, read }) => {
		const rows = [["€".repeat(21_841)], ['"'], [3]];
		const expectedRows = rows.slice(0, 2);
		expect(Buffer.byteLength(JSON.stringify(expectedRows))).toBe(64 * 1024);
		const { connections, run } = fixture();
		connections[read].mockResolvedValueOnce({ ...result, rows });
		expect(await run(name, input)).toEqual({
			ok: true,
			value: { ...result, rows: expectedRows, truncated: true },
		});
	},
);

it.each(dataTools)(
	"$name omits a first row that exceeds the byte limit",
	async ({ name, input, read }) => {
		const { connections, run } = fixture();
		connections[read].mockResolvedValueOnce({
			...result,
			rows: [["x".repeat(64 * 1024)], [2]],
		});
		expect(await run(name, input)).toEqual({
			ok: true,
			value: { ...result, rows: [], truncated: true },
		});
	},
);

it.each(dataTools)(
	"$name preserves driver truncation",
	async ({ name, input, read }) => {
		const { connections, run } = fixture();
		connections[read].mockResolvedValueOnce({ ...result, truncated: true });
		expect(await run(name, input)).toEqual({
			ok: true,
			value: { ...result, truncated: true },
		});
	},
);

it.each(dataTools)(
	"$name sanitizes driver errors",
	async ({ name, input, read }) => {
		const { connections, run } = fixture();
		connections[read].mockRejectedValueOnce(
			new DriverError("permission", "private driver detail"),
		);
		expect(await run(name, input)).toEqual({
			ok: false,
			error: { code: "permission", message: "The database denied permission." },
		});
	},
);
