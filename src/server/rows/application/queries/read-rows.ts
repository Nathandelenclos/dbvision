import type {
	DatabaseDriver,
	DatabaseStructure,
	PageRequest,
} from "../../../target-databases/domain/port.ts";

interface ConnectionScope {
	readonly userId: string;
	readonly connectionId: string;
}

interface RowsDependencies {
	getStructureWithDriver: (
		scope: ConnectionScope,
	) => Promise<
		| { structure: DatabaseStructure; driver: Pick<DatabaseDriver, "readPage"> }
		| undefined
	>;
	/** Largest page the instance reads, when it caps pages. A public demo does (ADR-0019). */
	maxPageRows?: number;
}

export async function readRows(
	{
		getStructureWithDriver,
		maxPageRows = Number.POSITIVE_INFINITY,
	}: RowsDependencies,
	{
		userId,
		connectionId,
		schema,
		table,
		...page
	}: ConnectionScope & PageRequest & { schema: string; table: string },
) {
	const target = await getStructureWithDriver({ userId, connectionId });
	if (!target) return { error: "connection-not-found" } as const;

	const detail = target.structure.schemas
		.find(({ name }) => name === schema)
		?.tables.find(({ name }) => name === table);
	if (!detail) return { error: "table-not-found" } as const;

	const columnsByName = new Set(detail.columns.map(({ name }) => name));
	if (
		[...(page.orderBy ?? []), ...(page.filters ?? [])].some(
			({ column }) => !columnsByName.has(column),
		)
	) {
		return { error: "unknown-column" } as const;
	}

	const { columns, rows, truncated } = await target.driver.readPage(
		{ schema, name: table },
		{ ...page, limit: Math.min(page.limit, maxPageRows) },
		detail,
	);
	return { columns, rows, hasMore: truncated };
}
