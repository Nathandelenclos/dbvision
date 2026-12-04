import type Database from "better-sqlite3";
import type { DatabaseStructure, ForeignKey } from "../../domain/port.ts";

type CatalogColumn = {
	name: string;
	type: string;
	notnull: number;
	dflt_value: string | null;
	pk: number;
	hidden: number;
};

type CatalogKey = {
	id: number;
	table: string;
	from: string;
	to: string | null;
};
type CatalogIndex = { name: string; unique: number; origin: string };

function primaryColumns(columns: CatalogColumn[]): CatalogColumn[] {
	return columns.filter(({ pk }) => pk > 0).sort((a, b) => a.pk - b.pk);
}

export function readStructure(db: Database.Database): DatabaseStructure {
	const catalog = db
		.prepare<[], { name: string; type: "table" | "view" }>(`
		SELECT name, type FROM main.sqlite_master
		WHERE type IN ('table', 'view') AND substr(name, 1, 7) <> 'sqlite_'
		ORDER BY name
	`)
		.all();
	const tableInfo = db.prepare<[string], CatalogColumn>(
		"SELECT * FROM pragma_table_xinfo(?, 'main') ORDER BY cid",
	);
	const indexList = db.prepare<[string], CatalogIndex>(
		"SELECT name, \"unique\", origin FROM pragma_index_list(?, 'main') ORDER BY name",
	);
	const indexInfo = db.prepare<[string], { name: string | null }>(
		"SELECT name FROM pragma_index_info(?, 'main') ORDER BY seqno",
	);
	const foreignKeyList = db.prepare<[string], CatalogKey>(
		'SELECT id, "table", "from", "to" FROM pragma_foreign_key_list(?, \'main\') ORDER BY id, seq',
	);

	const tables = catalog.map(({ name, type }) => {
		const info = tableInfo.all(name);
		const primary = primaryColumns(info);
		const indexRows = indexList.all(name);
		const rowIdAlias =
			primary.length === 1 &&
			primary[0]?.type.toUpperCase() === "INTEGER" &&
			!indexRows.some(({ origin }) => origin === "pk");
		const columns = info
			.filter(({ hidden }) => hidden !== 1)
			.map((column) => ({
				name: column.name,
				type: column.type,
				nullable: column.notnull === 0 && !(rowIdAlias && column.pk > 0),
				default: column.dflt_value,
			}));
		const indexes = indexRows
			.filter(({ origin }) => origin !== "pk")
			.flatMap((index) => {
				const columns = indexInfo.all(index.name).map(({ name }) => name);
				// The port can only represent column indexes. SQLite returns null for an expression.
				return columns.every((column) => column !== null)
					? [{ name: index.name, unique: index.unique === 1, columns }]
					: [];
			});
		const foreignKeys: ForeignKey[] = [];
		const keys = Map.groupBy(foreignKeyList.all(name), ({ id }) => id);
		for (const rows of keys.values()) {
			const referencedTable = rows[0]?.table ?? "";
			const columns = rows.map((row) => row.from);
			const to = rows.map((row) => row.to);
			foreignKeys.push({
				name: `${name}_${columns.join("_")}_fkey`,
				columns,
				references: {
					schema: "main",
					table: referencedTable,
					columns: to.every((column) => column !== null)
						? to
						: primaryColumns(tableInfo.all(referencedTable)).map(
								({ name }) => name,
							),
				},
			});
		}
		return {
			name,
			kind: type === "view" ? ("view" as const) : ("base table" as const),
			estimatedRows: null,
			columns,
			primaryKey: primary.map(({ name }) => name),
			indexes,
			foreignKeys,
		};
	});

	return { schemas: [{ name: "main", tables }] };
}
