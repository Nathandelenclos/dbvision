import type {
	ConnectionViews,
	OpenDriver,
} from "../../connections/application/index.ts";
import { executeQuery, queryLimits } from "../../query/application/index.ts";
import {
	getStructureSummary,
	getTableDetail,
	type StructureQueries,
} from "../../structure/application/index.ts";
import type { ToolConnections } from "../application/context.ts";

export function createToolConnections(
	views: ConnectionViews,
	structure: StructureQueries,
	openDriver: OpenDriver,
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
		async aiDataMode({ userId, connectionId }) {
			return (await views.get(userId, connectionId))?.aiDataMode;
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
		async sampleRows({ schema, table, limit, ...scope }) {
			const driver = await openDriver(scope);
			return driver?.readPage({ schema, name: table }, { limit, offset: 0 });
		},
		async runQuery(input) {
			const result = await executeQuery(
				openDriver,
				{ ...input, timeoutMs: queryLimits.timeoutMs.default },
				() => performance.now(),
			);
			return "error" in result ? undefined : result;
		},
	};
}
