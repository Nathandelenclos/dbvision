import { expect, it, vi } from "vitest";
import type {
	AiDataMode,
	OpenDriver,
} from "../../connections/application/index.ts";
import {
	auditedDriver,
	recordExecution,
} from "../../query-log/application/index.ts";
import type { StructureQueries } from "../../structure/application/index.ts";
import { stubDriver } from "../../testing/stub-driver.ts";
import { runTool } from "../application/catalog.ts";
import { createToolConnections } from "./connections.ts";

const connectionView = {
	id: "db",
	name: "Sales",
	engine: "postgres" as const,
	host: "private-host",
	port: 5432,
	database: "sales",
	user: "database-user",
	ssl: "require" as const,
	file: null,
	hasPassword: true,
	createdAt: new Date(0),
	updatedAt: new Date(0),
	aiDataMode: "results" as const,
};

it("reuses the caller-scoped connection list and structure reader", async () => {
	const list = vi.fn(async () => [connectionView]);
	const getStructure = vi.fn<StructureQueries["getStructure"]>(async () => ({
		schemas: [
			{
				name: "sales",
				tables: [
					{
						name: "orders",
						kind: "base table" as const,
						estimatedRows: 100,
						columns: [],
						primaryKey: [],
						indexes: [],
						foreignKeys: [],
					},
				],
			},
		],
	}));
	const connections = createToolConnections(
		{ list, get: vi.fn() },
		{ getStructure },
		vi.fn<OpenDriver>(),
	);

	const chat = { userId: "owner", origin: "assistant", connections } as const;
	expect(await runTool("list_connections", {}, chat)).toEqual({
		ok: true,
		value: [{ id: "db", name: "Sales", engine: "postgres" }],
	});
	expect(list).toHaveBeenCalledWith("owner");
	// The port itself exposes id, name and engine only.
	expect(Object.keys((await connections.list(chat))[0] ?? {}).sort()).toEqual([
		"engine",
		"id",
		"name",
	]);
	expect(getStructure).not.toHaveBeenCalled();

	expect(await runTool("list_tables", { connectionId: "db" }, chat)).toEqual({
		ok: true,
		value: [{ schema: "sales", name: "orders", kind: "base table" }],
	});
	expect(getStructure).toHaveBeenLastCalledWith({
		userId: "owner",
		connectionId: "db",
		origin: "assistant",
	});

	const mcp = { ...chat, origin: "mcp", clientId: "verified-client" } as const;
	expect(await runTool("list_tables", { connectionId: "db" }, mcp)).toEqual({
		ok: true,
		value: [{ schema: "sales", name: "orders", kind: "base table" }],
	});

	expect(
		await runTool(
			"describe_table",
			{ connectionId: "db", schema: "sales", table: "orders" },
			mcp,
		),
	).toEqual({
		ok: true,
		value: { columns: [], primaryKey: [], indexes: [], foreignKeys: [] },
	});
	expect(getStructure).toHaveBeenLastCalledWith({
		userId: "owner",
		connectionId: "db",
		origin: "mcp",
		clientId: "verified-client",
	});

	getStructure.mockResolvedValueOnce(undefined);
	expect(
		await runTool(
			"describe_table",
			{ connectionId: "db", schema: "sales", table: "orders" },
			{ ...mcp, userId: "other" },
		),
	).toEqual({
		ok: false,
		error: { code: "connection-not-found", message: "Connection not found" },
	});
	expect(getStructure).toHaveBeenLastCalledWith(
		expect.objectContaining({ userId: "other" }),
	);
});

const query = { connectionId: "db", sql: "SELECT id FROM orders" };
const table = { connectionId: "db", schema: "sales", table: "orders" };

function dataConnections(aiDataMode: AiDataMode = "results") {
	const result = { columns: [], rows: [[1]], truncated: false };
	const execute = vi.fn(async () => result);
	const readPage = vi.fn(async () => result);
	const driver = { ...stubDriver(), execute, readPage };
	const insert = vi.fn<Parameters<typeof recordExecution>[0]["insert"]>();
	const open = vi.fn<OpenDriver>(async (scope) => {
		if (scope.userId !== "owner" || scope.connectionId !== "db") return;
		return auditedDriver(driver, scope, (entry) =>
			recordExecution(
				{ insert, createId: () => "execution", seal: vi.fn() },
				entry,
			),
		);
	});
	const get = vi.fn(async (userId: string, id: string) =>
		userId === "owner" && id === "db"
			? { ...connectionView, aiDataMode }
			: undefined,
	);
	const connections = createToolConnections(
		{ list: vi.fn(), get },
		{ getStructure: vi.fn() },
		open,
	);
	return { connections, execute, get, insert, open, readPage, result };
}

it("refuses MCP samples in schema mode before opening or auditing a driver", async () => {
	const { connections, get, insert, open, readPage } =
		dataConnections("schema");
	expect(
		await runTool("sample_rows", table, {
			userId: "owner",
			origin: "mcp",
			connections,
		}),
	).toMatchObject({
		ok: false,
		error: { code: "data-mode-forbids-rows" },
	});
	expect(get).toHaveBeenCalledExactlyOnceWith("owner", "db");
	expect(open).not.toHaveBeenCalled();
	expect(readPage).not.toHaveBeenCalled();
	expect(insert).not.toHaveBeenCalled();
});

it("records MCP samples and assistant queries before returning the rows", async () => {
	const { connections, execute, insert, readPage, result } = dataConnections();
	const createdAt = new Date("2026-12-05T00:00:00Z");
	vi.useFakeTimers({ now: createdAt, toFake: ["Date", "performance"] });
	try {
		const mcp = {
			userId: "owner",
			origin: "mcp",
			clientId: "verified-client",
			connections,
		} as const;
		const assistant = {
			userId: "owner",
			origin: "assistant",
			connections,
		} as const;
		expect(await runTool("sample_rows", table, mcp)).toEqual({
			ok: true,
			value: result,
		});
		expect(readPage).toHaveBeenCalledExactlyOnceWith(
			{ schema: "sales", name: "orders" },
			{ limit: 20, offset: 0 },
		);
		expect(insert).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				createdAt,
				userId: "owner",
				connectionId: "db",
				origin: "mcp",
				mcpClientId: "verified-client",
				operation: "readPage",
				status: "ok",
				rowCount: 1,
				durationMs: 0,
			}),
		);
		expect(await runTool("run_query", query, assistant)).toEqual({
			ok: true,
			value: result,
		});
		expect(execute).toHaveBeenCalledExactlyOnceWith(query.sql, {
			maxRows: 100,
			timeoutMs: 30_000,
		});
		expect(insert).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({
				createdAt,
				userId: "owner",
				connectionId: "db",
				origin: "assistant",
				mcpClientId: null,
				operation: "execute",
				status: "ok",
				rowCount: 1,
				durationMs: 0,
				statement: null,
			}),
		);
		expect(insert).toHaveBeenCalledTimes(2);
	} finally {
		vi.useRealTimers();
	}
});

it.each([
	["sample_rows", table],
	["run_query", query],
] as const)(
	"%s refuses another user's connection without executing or auditing",
	async (name, input) => {
		const { connections, execute, get, insert, open, readPage } =
			dataConnections();
		const actor = {
			userId: "other",
			origin: "mcp",
			clientId: "verified-client",
		} as const;
		expect(await runTool(name, input, { ...actor, connections })).toEqual({
			ok: false,
			error: { code: "connection-not-found", message: "Connection not found" },
		});
		if (name === "sample_rows") {
			expect(get).toHaveBeenCalledExactlyOnceWith(actor.userId, "db");
			expect(open).not.toHaveBeenCalled();
		} else {
			expect(open).toHaveBeenCalledExactlyOnceWith({
				...actor,
				connectionId: "db",
			});
		}
		expect(readPage).not.toHaveBeenCalled();
		expect(execute).not.toHaveBeenCalled();
		expect(insert).not.toHaveBeenCalled();
	},
);
