import type { DatabaseStructure } from "../../../target-databases/domain/port.ts";

export interface ConnectionScope {
	readonly userId: string;
	readonly connectionId: string;
}

export interface StructureQueries {
	/** Reads the catalog only if the connection belongs to the requesting user. */
	getStructure: (
		scope: ConnectionScope,
	) => Promise<DatabaseStructure | undefined>;
}

export async function getStructureSummary(
	queries: StructureQueries,
	scope: ConnectionScope,
) {
	const structure = await queries.getStructure(scope);
	return (
		structure && {
			schemas: structure.schemas.map(({ name, tables }) => ({
				name,
				tables: tables.map(({ name, kind }) => ({ name, kind })),
			})),
		}
	);
}

/** Returns undefined for a missing connection and null for a missing schema or table. */
export async function getTableDetail(
	queries: StructureQueries,
	{
		schema,
		table,
		...scope
	}: ConnectionScope & { schema: string; table: string },
) {
	const structure = await queries.getStructure(scope);
	if (!structure) return undefined;
	return (
		structure.schemas
			.find(({ name }) => name === schema)
			?.tables.find(({ name }) => name === table) ?? null
	);
}
