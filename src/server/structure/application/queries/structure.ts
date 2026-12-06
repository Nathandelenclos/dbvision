import type { OpenDriver } from "../../../connections/application/index.ts";
import type { DatabaseStructure } from "../../../target-databases/domain/port.ts";

export interface ConnectionScope {
	readonly userId: string;
	readonly connectionId: string;
}

export type StructureReadScope = ConnectionScope &
	Partial<Pick<Parameters<OpenDriver>[0], "origin" | "clientId">>;

export interface StructureQueries {
	/** Reads the catalog only if the connection belongs to the requesting user. */
	getStructure: (
		scope: StructureReadScope,
	) => Promise<DatabaseStructure | undefined>;
}

export async function getStructureSummary(
	queries: StructureQueries,
	scope: StructureReadScope,
) {
	const structure = await queries.getStructure(scope);
	return (
		structure && {
			schemas: structure.schemas.map(({ name, tables }) => ({
				name,
				tables: tables.map(({ name, kind, estimatedRows }) => ({
					name,
					kind,
					estimatedRows,
				})),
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
	}: StructureReadScope & { schema: string; table: string },
) {
	const structure = await queries.getStructure(scope);
	if (!structure) return undefined;
	return (
		structure.schemas
			.find(({ name }) => name === schema)
			?.tables.find(({ name }) => name === table) ?? null
	);
}
