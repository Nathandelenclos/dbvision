import type { ConnectionViews } from "../../connections/application/index.ts";
import {
	getStructureSummary,
	getTableDetail,
	type StructureQueries,
	type StructureReadScope,
} from "../../structure/application/index.ts";
import type { ToolConnections } from "../domain/tool.ts";

export function createToolConnections(
	views: Pick<ConnectionViews, "list">,
	structure: StructureQueries,
): ToolConnections {
	return {
		list: (userId) => views.list(userId),
		async listTables({ origin, ...scope }) {
			const summary = await getStructureSummary(structure, {
				...scope,
				origin: origin === "mcp" ? "mcp" : "assistant",
			});
			return summary?.schemas.flatMap(({ name: schema, tables }) =>
				tables.map(({ name, kind }) => ({ schema, name, kind })),
			);
		},
		async describeTable({ origin, ...scope }) {
			const query: StructureReadScope & { schema: string; table: string } = {
				...scope,
				origin: origin === "mcp" ? "mcp" : "assistant",
			};
			const table = await getTableDetail(structure, query);
			if (!table) return table;
			const { columns, primaryKey, indexes, foreignKeys } = table;
			return { columns, primaryKey, indexes, foreignKeys };
		},
	};
}
