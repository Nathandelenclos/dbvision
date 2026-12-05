import { expect, it, vi } from "vitest";
import { DriverError } from "../../target-databases/domain/port.ts";
import type { ToolConnections, ToolContext } from "../domain/tool.ts";
import { runTool, toolCatalog } from "./catalog.ts";

const connection = { id: "db", name: "Sales", engine: "postgres" };
const tableRef = { connectionId: "db", schema: "sales", table: "orders" };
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

function fixture() {
	const connections = {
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
	};
	const context: ToolContext = {
		userId: "owner",
		origin: "mcp",
		clientId: "client",
		connections,
	};
	const run = (name: string, input: unknown, userId = context.userId) =>
		runTool(name, input, { ...context, userId });
	return { connections, context, run };
}

it("exposes exactly the schema tools", () => {
	expect(toolCatalog.map(({ name }) => name)).toEqual([
		"list_connections",
		"list_tables",
		"describe_table",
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
