import type sql from "mssql";
import type {
	Column,
	DatabaseStructure,
	Schema,
	Table,
} from "../../domain/port.ts";
import type { PageColumn } from "./page.ts";

type Located = { schema: string; table: string };
type TableRow = Located & { kind: Table["kind"]; estimatedRows: number | null };
type ColumnRow = Located &
	Column & { systemType: string | null; hidden: boolean };
type IndexRow = Located & {
	name: string;
	column: string;
	unique: boolean;
	primary: boolean;
};
type ForeignKeyRow = Located & {
	name: string;
	column: string;
	referencedSchema: string;
	referencedTable: string;
	referencedColumn: string;
};

const catalog = `
SELECT s.name
FROM sys.schemas AS s
LEFT JOIN sys.database_principals AS owner ON owner.principal_id = s.principal_id
WHERE s.name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest')
	AND ISNULL(owner.is_fixed_role, 0) = 0
ORDER BY s.name;

SELECT t.TABLE_SCHEMA AS [schema], t.TABLE_NAME AS [table], LOWER(t.TABLE_TYPE) AS kind,
	CASE WHEN t.TABLE_TYPE = 'BASE TABLE' THEN p.estimatedRows END AS estimatedRows
FROM INFORMATION_SCHEMA.TABLES AS t
OUTER APPLY (
	SELECT CONVERT(float, SUM(p.rows)) AS estimatedRows
	FROM sys.partitions AS p
	WHERE p.object_id = OBJECT_ID(QUOTENAME(t.TABLE_SCHEMA) + N'.' + QUOTENAME(t.TABLE_NAME))
		AND p.index_id IN (0, 1)
) AS p
ORDER BY t.TABLE_SCHEMA, t.TABLE_NAME;

SELECT i.TABLE_SCHEMA AS [schema], i.TABLE_NAME AS [table], i.COLUMN_NAME AS name,
	t.name + CASE
		WHEN t.is_user_defined = 1 THEN N''
		WHEN t.name IN ('nvarchar', 'nchar', 'varchar', 'char', 'varbinary', 'binary') THEN
			CONCAT(N'(', CASE WHEN c.max_length = -1 THEN N'max'
				ELSE CONVERT(nvarchar(5), c.max_length / CASE WHEN t.name IN ('nvarchar', 'nchar') THEN 2 ELSE 1 END)
			END, N')')
		WHEN t.name IN ('decimal', 'numeric') THEN CONCAT(N'(', c.precision, N',', c.scale, N')')
		WHEN t.name IN ('datetime2', 'datetimeoffset', 'time') THEN CONCAT(N'(', c.scale, N')')
		ELSE N''
	END AS type,
	c.is_nullable AS nullable, i.COLUMN_DEFAULT AS [default],
	TYPE_NAME(c.system_type_id) AS systemType, c.is_hidden AS hidden
FROM INFORMATION_SCHEMA.COLUMNS AS i
JOIN sys.columns AS c ON c.object_id = OBJECT_ID(QUOTENAME(i.TABLE_SCHEMA) + N'.' + QUOTENAME(i.TABLE_NAME))
	AND c.name = i.COLUMN_NAME
JOIN sys.types AS t ON t.user_type_id = c.user_type_id
ORDER BY i.TABLE_SCHEMA, i.TABLE_NAME, c.column_id;

SELECT s.name AS [schema], o.name AS [table], i.name, c.name AS [column],
	i.is_unique AS [unique], i.is_primary_key AS [primary]
FROM sys.indexes AS i
JOIN sys.objects AS o ON o.object_id = i.object_id
JOIN sys.schemas AS s ON s.schema_id = o.schema_id
JOIN sys.index_columns AS k ON k.object_id = i.object_id AND k.index_id = i.index_id
JOIN sys.columns AS c ON c.object_id = k.object_id AND c.column_id = k.column_id
WHERE i.is_hypothetical = 0 AND k.key_ordinal > 0
ORDER BY s.name, o.name, i.name, k.key_ordinal;

SELECT s.name AS [schema], o.name AS [table], f.name, c.name AS [column],
	rs.name AS referencedSchema, ro.name AS referencedTable, rc.name AS referencedColumn
FROM sys.foreign_keys AS f
JOIN sys.foreign_key_columns AS k ON k.constraint_object_id = f.object_id
JOIN sys.objects AS o ON o.object_id = k.parent_object_id
JOIN sys.schemas AS s ON s.schema_id = o.schema_id
JOIN sys.columns AS c ON c.object_id = o.object_id AND c.column_id = k.parent_column_id
JOIN sys.objects AS ro ON ro.object_id = k.referenced_object_id
JOIN sys.schemas AS rs ON rs.schema_id = ro.schema_id
JOIN sys.columns AS rc ON rc.object_id = ro.object_id AND rc.column_id = k.referenced_column_id
ORDER BY s.name, o.name, f.name, k.constraint_column_id;`;

const tableKey = ({ schema, table }: Located) =>
	JSON.stringify([schema, table]);

export async function readStructure(
	pool: sql.ConnectionPool,
	pageColumns?: WeakMap<Table, PageColumn[]>,
): Promise<DatabaseStructure> {
	const {
		recordsets: [schemas, tables, columns, indexes, foreignKeys],
	} = await pool
		.request()
		.batch<[{ name: string }, TableRow, ColumnRow, IndexRow, ForeignKeyRow]>(
			catalog,
		);
	const structure = new Map<string, Schema>(
		schemas.map(({ name }) => [name, { name, tables: [] }]),
	);
	const owners = new Map<string, Table>();
	for (const row of tables) {
		const schema = structure.get(row.schema);
		if (!schema) continue;
		const table: Table = {
			name: row.table,
			kind: row.kind,
			estimatedRows: row.estimatedRows,
			columns: [],
			primaryKey: [],
			indexes: [],
			foreignKeys: [],
		};
		owners.set(tableKey(row), table);
		pageColumns?.set(table, []);
		schema.tables.push(table);
	}
	for (const { schema, table, systemType, hidden, ...column } of columns) {
		const owner = owners.get(tableKey({ schema, table }));
		if (!owner) continue;
		owner.columns.push(column);
		if (!hidden) {
			pageColumns?.get(owner)?.push({
				name: column.name,
				type: systemType,
				keyOrdinal: null,
			});
		}
	}
	for (const row of indexes) {
		const table = owners.get(tableKey(row));
		if (!table) continue;
		if (row.primary) {
			table.primaryKey.push(row.column);
			const column = pageColumns
				?.get(table)
				?.find(({ name }) => name === row.column);
			if (column) column.keyOrdinal = table.primaryKey.length;
			continue;
		}
		let index = table.indexes.at(-1);
		if (!index || index.name !== row.name) {
			index = { name: row.name, unique: row.unique, columns: [] };
			table.indexes.push(index);
		}
		index.columns.push(row.column);
	}
	for (const row of foreignKeys) {
		const table = owners.get(tableKey(row));
		if (!table) continue;
		let key = table.foreignKeys.at(-1);
		if (!key || key.name !== row.name) {
			key = {
				name: row.name,
				columns: [],
				references: {
					schema: row.referencedSchema,
					table: row.referencedTable,
					columns: [],
				},
			};
			table.foreignKeys.push(key);
		}
		key.columns.push(row.column);
		key.references.columns.push(row.referencedColumn);
	}
	return { schemas: [...structure.values()] };
}
