import { expect, it, vi } from "vitest";
import type { StructureQueries } from "../../structure/application/index.ts";
import { runTool } from "../application/catalog.ts";
import { createToolConnections } from "./connections.ts";

it("reuses the caller-scoped connection list and structure reader", async () => {
	const list = vi.fn(async () => [
		{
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
		},
	]);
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
	const connections = createToolConnections({ list }, { getStructure });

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
