import type { ConnectionViews } from "../../connections/application/index.ts";
import {
	getStructureSummary,
	getTableDetail,
	type StructureQueries,
} from "../../structure/application/index.ts";
import type { ToolConnections } from "../domain/tool.ts";

export function createToolConnections(
	views: Pick<ConnectionViews, "list">,
	structure: StructureQueries,
): ToolConnections {
	return {
		// Project here too, so a port consumer never sees host, user or ssl.
		async list({ userId }) {
			return (await views.list(userId)).map(({ id, name, engine }) => ({
				id,
				name,
				engine,
			}));
		},
		async listTables(scope) {
			const summary = await getStructureSummary(structure, scope);
			return summary?.schemas.flatMap(({ name: schema, tables }) =>
				tables.map(({ name, kind }) => ({ schema, name, kind })),
			);
		},
		async describeTable(scope) {
			const table = await getTableDetail(structure, scope);
			if (!table) return table;
			const { columns, primaryKey, indexes, foreignKeys } = table;
			return { columns, primaryKey, indexes, foreignKeys };
		},
	};
}
