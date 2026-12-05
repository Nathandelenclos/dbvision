import type {
	StructureQueries,
	StructureReadScope,
} from "../../../structure/application/index.ts";

export async function getCompletions(
	queries: StructureQueries,
	scope: Pick<StructureReadScope, "userId" | "connectionId">,
) {
	const catalog = await queries.getStructure({
		...scope,
		origin: "sql-editor",
	});
	if (!catalog) return undefined;

	return Object.fromEntries(
		catalog.schemas.flatMap(({ name: schema, tables }) =>
			tables.map(
				({ name, columns }) =>
					[`${schema}.${name}`, columns.map((column) => column.name)] as const,
			),
		),
	);
}
