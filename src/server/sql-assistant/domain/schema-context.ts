type CatalogTable = {
	name: string;
	columns: { name: string; type: string }[];
	primaryKey: string[];
	foreignKeys: {
		columns: string[];
		references: { schema: string; table: string; columns: string[] };
	}[];
};

const tableLimit = 50;

function words(text: string) {
	return (
		text
			.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
			.toLowerCase()
			.match(/[\p{L}\p{N}]+/gu) ?? []
	);
}

export function selectSchemaContext(
	request: string,
	schemas: { name: string; tables: CatalogTable[] }[],
) {
	const tables = schemas.flatMap(({ name: schema, tables }) =>
		tables.map(({ name, columns, primaryKey, foreignKeys }) => ({
			schema,
			name,
			columns: columns.map(({ name, type }) => ({ name, type })),
			primaryKey,
			foreignKeys: foreignKeys.map(
				({
					columns,
					references: { schema, table, columns: targetColumns },
				}) => ({
					columns,
					references: { schema, table, columns: targetColumns },
				}),
			),
		})),
	);
	if (tables.length <= tableLimit) return tables;

	// shortcut: exact word overlap and one hop of foreign keys, revisit if common requests miss relevant tables.
	const terms = new Set(words(request));
	const ranked = tables
		.map((table) => {
			const identifiers = new Set(
				words([table.name, ...table.columns.map(({ name }) => name)].join(" ")),
			);
			return {
				table,
				score: [...identifiers].filter((word) => terms.has(word)).length,
			};
		})
		.sort((a, b) => b.score - a.score);
	const key = (schema: string, table: string) =>
		JSON.stringify([schema, table]);
	const byName = new Map(
		tables.map((table) => [key(table.schema, table.name), table]),
	);
	const selected = new Set<(typeof tables)[number]>();
	for (const { table, score } of ranked) {
		if (selected.size === tableLimit) break;
		selected.add(table);
		if (score === 0) continue;
		for (const { references } of table.foreignKeys) {
			if (selected.size === tableLimit) break;
			const target = byName.get(key(references.schema, references.table));
			if (target) selected.add(target);
		}
	}
	return [...selected];
}
