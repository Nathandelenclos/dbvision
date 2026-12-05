import type {
	StructureQueries,
	StructureReadScope,
} from "../../../structure/application/index.ts";

/** Returns undefined for a missing connection and null for a missing schema. */
export async function getDiagram(
	queries: StructureQueries,
	{ schema, ...scope }: StructureReadScope & { schema?: string },
) {
	const catalog = await queries.getStructure(scope);
	if (!catalog) return undefined;
	const schemas =
		schema === undefined
			? catalog.schemas
			: catalog.schemas.filter(({ name }) => name === schema);
	if (schema !== undefined && schemas.length === 0) return null;

	const tableNames = new Map(
		schemas.map(({ name, tables }) => [
			name,
			new Set(tables.map((table) => table.name)),
		]),
	);
	const tables = schemas.flatMap(({ name: schema, tables }) =>
		tables.map(({ name, kind, columns, primaryKey }) => {
			const keyColumns = new Set(primaryKey);
			return {
				schema,
				name,
				kind,
				columns: columns.map(({ name, type }) => ({
					name,
					type,
					primaryKey: keyColumns.has(name),
				})),
			};
		}),
	);
	const relations = schemas.flatMap(({ name: schema, tables }) =>
		tables.flatMap(({ name: table, foreignKeys }) =>
			foreignKeys
				.filter(({ references }) =>
					tableNames.get(references.schema)?.has(references.table),
				)
				.map(({ name, columns, references }) => ({
					name,
					from: { schema, table, columns },
					to: references,
				})),
		),
	);
	return { tables, relations };
}
