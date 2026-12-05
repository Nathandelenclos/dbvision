import { expect, it, vi } from "vitest";
import type { ToolConnections } from "../../tools/application/index.ts";
import { restrictToConnections } from "./restrict-to-connections.ts";

it("filters listings and keeps denied IDs away from every scoped tool", async () => {
	const actor = { userId: "user", origin: "mcp" } as const;
	const allowed = { id: "allowed", name: "Allowed", engine: "sqlite" } as const;
	const connections = {
		list: vi.fn<ToolConnections["list"]>(async () => [
			allowed,
			{ ...allowed, id: "denied" },
		]),
		aiDataMode: vi.fn<ToolConnections["aiDataMode"]>(async () => "schema"),
		listTables: vi.fn<ToolConnections["listTables"]>(async () => []),
		describeTable: vi.fn<ToolConnections["describeTable"]>(async () => null),
		sampleRows: vi.fn<ToolConnections["sampleRows"]>(async () => undefined),
		runQuery: vi.fn<ToolConnections["runQuery"]>(async () => undefined),
	};
	const restricted = restrictToConnections(connections, [allowed.id]);
	expect(await restricted.list(actor)).toEqual([allowed]);
	const denied = {
		...actor,
		connectionId: "denied",
		schema: "main",
		table: "items",
		limit: 5,
		sql: "SELECT 1",
		maxRows: 5,
	};
	for (const method of [
		"aiDataMode",
		"listTables",
		"describeTable",
		"sampleRows",
		"runQuery",
	] as const) {
		expect(await restricted[method](denied)).toBeUndefined();
		expect(connections[method]).not.toHaveBeenCalled();
		const input = { ...denied, connectionId: allowed.id };
		expect(await restricted[method](input)).toEqual(
			await connections[method](input),
		);
		expect(connections[method]).toHaveBeenNthCalledWith(1, input);
	}
});
