import type pg from "pg";
import type {
	Column,
	DatabaseStructure,
	ForeignKey,
	Index,
	Schema,
	Table,
} from "../../domain/port.ts";

type Located = { schema: string; table: string };

/** Catalog rows, one query each, as `readCatalog` returns them. */
export interface CatalogRows {
	schemas: { name: string }[];
	tables: {
		schema: string;
		name: string;
		kind: Table["kind"];
		reltuples: number;
	}[];
	columns: (Located & Column)[];
	indexes: (Located & Index & { primary: boolean })[];
	foreignKeys: (Located & {
		name: string;
		columns: string[];
		referencedSchema: string;
		referencedTable: string;
		referencedColumns: string[];
	})[];
}

// System schemas: pg_catalog, pg_toast, pg_temp_N and information_schema.
const userSchema = `n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\\_%'`;
// Ordinary, partitioned and foreign tables, views and materialized views. Partitions show through their parent.
const userTable = `c.relkind IN ('r', 'p', 'f', 'v', 'm') AND NOT c.relispartition AND ${userSchema}`;

/** Column names of `keys` (attribute numbers of table `table`), in key order. */
const columnNames = (keys: string, table: string) =>
	`ARRAY(SELECT a.attname::text FROM unnest(${keys}) WITH ORDINALITY AS part(attnum, position)
		JOIN pg_attribute a ON a.attrelid = ${table} AND a.attnum = part.attnum ORDER BY part.position)`;

// pg_catalog rather than information_schema: it keeps type modifiers and describes indexes.
// Needs PostgreSQL 12 or later (pg_attribute.attgenerated).
const queries = {
	schemas: `SELECT n.nspname AS name FROM pg_namespace n WHERE ${userSchema} ORDER BY n.nspname`,
	tables: `SELECT n.nspname AS schema, c.relname AS name,
			CASE WHEN c.relkind IN ('v', 'm') THEN 'view' ELSE 'base table' END AS kind,
			-- -1: never analyzed. PostgreSQL 12-13 report 0 for a partitioned table, which stores no rows.
			CASE WHEN c.relkind = 'p' AND c.reltuples = 0 THEN -1 ELSE c.reltuples END AS reltuples
		FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE ${userTable}
		ORDER BY n.nspname, c.relname`,
	// A generated column stores its expression in pg_attrdef too: it is not a default.
	columns: `SELECT n.nspname AS schema, c.relname AS table, a.attname AS name,
			format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable,
			CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS default
		FROM pg_attribute a
		JOIN pg_class c ON c.oid = a.attrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
		WHERE a.attnum > 0 AND NOT a.attisdropped AND ${userTable}
		ORDER BY n.nspname, c.relname, a.attnum`,
	// Key columns only, without INCLUDE columns. Expression parts have no column and are left out.
	indexes: `SELECT n.nspname AS schema, c.relname AS table, i.relname AS name,
			${columnNames("(x.indkey::int2[])[0:x.indnkeyatts - 1]", "c.oid")} AS columns,
			x.indisunique AS unique, x.indisprimary AS primary
		FROM pg_index x
		JOIN pg_class c ON c.oid = x.indrelid
		JOIN pg_class i ON i.oid = x.indexrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE ${userTable}
		ORDER BY n.nspname, c.relname, i.relname`,
	// conparentid = 0 skips the copies PostgreSQL adds for each partition of a referenced table.
	foreignKeys: `SELECT n.nspname AS schema, c.relname AS table, k.conname AS name,
			${columnNames("k.conkey", "k.conrelid")} AS columns,
			rn.nspname AS "referencedSchema", r.relname AS "referencedTable",
			${columnNames("k.confkey", "k.confrelid")} AS "referencedColumns"
		FROM pg_constraint k
		JOIN pg_class c ON c.oid = k.conrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		JOIN pg_class r ON r.oid = k.confrelid
		JOIN pg_namespace rn ON rn.oid = r.relnamespace
		WHERE k.contype = 'f' AND k.conparentid = 0 AND ${userTable}
		ORDER BY n.nspname, c.relname, k.conname`,
} as const;

/** Reads the catalog on one connection, from one snapshot, so that the rows agree. */
export async function readCatalog(client: pg.ClientBase): Promise<CatalogRows> {
	const rows = async <Row extends pg.QueryResultRow>(text: string) =>
		(await client.query<Row>(text)).rows;
	await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
	let catalog: CatalogRows;
	try {
		catalog = {
			schemas: await rows(queries.schemas),
			tables: await rows(queries.tables),
			columns: await rows(queries.columns),
			indexes: await rows(queries.indexes),
			foreignKeys: await rows(queries.foreignKeys),
		};
	} catch (error) {
		// Report the query failure, not a ROLLBACK that fails on the same broken connection.
		await client.query("ROLLBACK").catch(() => {});
		throw error;
	}
	await client.query("ROLLBACK");
	return catalog;
}

/** Nests catalog rows into the port's structure, keeping the order of the rows. */
export function assembleStructure(rows: CatalogRows): DatabaseStructure {
	const schemas = new Map<string, Schema>(
		rows.schemas.map(({ name }) => [name, { name, tables: [] }]),
	);
	const tables = new Map<string, Table>();
	const key = (schema: string, table: string) =>
		JSON.stringify([schema, table]);

	for (const { schema, name, kind, reltuples } of rows.tables) {
		const table: Table = {
			name,
			kind,
			estimatedRows:
				kind === "base table" && Number.isFinite(reltuples) && reltuples >= 0
					? Math.round(reltuples)
					: null,
			columns: [],
			primaryKey: [],
			indexes: [],
			foreignKeys: [],
		};
		tables.set(key(schema, name), table);
		schemas.get(schema)?.tables.push(table);
	}
	for (const { schema, table, ...column } of rows.columns) {
		tables.get(key(schema, table))?.columns.push(column);
	}
	for (const { schema, table, primary, ...index } of rows.indexes) {
		const owner = tables.get(key(schema, table));
		if (primary && owner) owner.primaryKey = index.columns;
		else owner?.indexes.push(index);
	}
	for (const { schema, table, ...foreignKey } of rows.foreignKeys) {
		tables.get(key(schema, table))?.foreignKeys.push(toForeignKey(foreignKey));
	}
	return { schemas: [...schemas.values()] };
}

function toForeignKey(
	row: Omit<CatalogRows["foreignKeys"][number], keyof Located>,
): ForeignKey {
	return {
		name: row.name,
		columns: row.columns,
		references: {
			schema: row.referencedSchema,
			table: row.referencedTable,
			columns: row.referencedColumns,
		},
	};
}
