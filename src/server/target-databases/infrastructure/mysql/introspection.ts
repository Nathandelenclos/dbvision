import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DriverError } from "../../domain/errors.ts";
import type { DatabaseStructure, Table } from "../../domain/port.ts";

interface TableRow extends RowDataPacket {
	name: string;
	tableType: "BASE TABLE" | "VIEW";
	rowEstimate: number | string | null;
}

interface ColumnRow extends RowDataPacket {
	tableName: string;
	name: string;
	type: string;
	isNullable: "YES" | "NO";
	defaultValue: string | null;
}

interface IndexRow extends RowDataPacket {
	tableName: string;
	name: string;
	columnName: string | null;
	nonUnique: number | string;
}

interface ForeignKeyRow extends RowDataPacket {
	tableName: string;
	name: string;
	columnName: string;
	referencedSchema: string;
	referencedTable: string;
	referencedColumn: string;
}

export type CatalogRows = {
	schema: string;
	tables: TableRow[];
	columns: ColumnRow[];
	indexes: IndexRow[];
	foreignKeys: ForeignKeyRow[];
};

export async function readCatalog(
	client: PoolConnection,
): Promise<CatalogRows> {
	await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
	await client.query("START TRANSACTION READ ONLY, WITH CONSISTENT SNAPSHOT");
	const [[database]] = await client.query<(RowDataPacket & { name: string })[]>(
		"SELECT DATABASE() AS name",
	);
	if (!database?.name)
		throw new DriverError("connection", "MySQL has no selected database");
	const [tables] = await client.query<TableRow[]>(`
		SELECT TABLE_NAME AS name, TABLE_TYPE AS tableType, TABLE_ROWS AS rowEstimate
		FROM information_schema.TABLES
		WHERE TABLE_SCHEMA = DATABASE() AND BINARY TABLE_SCHEMA = BINARY DATABASE()
		  AND TABLE_TYPE IN ('BASE TABLE', 'VIEW')
		ORDER BY TABLE_NAME`);
	const [columns] = await client.query<ColumnRow[]>(`
		SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name, COLUMN_TYPE AS type,
		       IS_NULLABLE AS isNullable, COLUMN_DEFAULT AS defaultValue
		FROM information_schema.COLUMNS
		WHERE TABLE_SCHEMA = DATABASE() AND BINARY TABLE_SCHEMA = BINARY DATABASE()
		ORDER BY TABLE_NAME, ORDINAL_POSITION`);
	const [indexes] = await client.query<IndexRow[]>(`
		SELECT TABLE_NAME AS tableName, INDEX_NAME AS name, COLUMN_NAME AS columnName,
		       NON_UNIQUE AS nonUnique
		FROM information_schema.STATISTICS
		WHERE TABLE_SCHEMA = DATABASE() AND BINARY TABLE_SCHEMA = BINARY DATABASE()
		ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`);
	const [foreignKeys] = await client.query<ForeignKeyRow[]>(`
		SELECT k.TABLE_NAME AS tableName, k.CONSTRAINT_NAME AS name, k.COLUMN_NAME AS columnName,
		       k.REFERENCED_TABLE_SCHEMA AS referencedSchema, k.REFERENCED_TABLE_NAME AS referencedTable,
		       k.REFERENCED_COLUMN_NAME AS referencedColumn
		FROM information_schema.KEY_COLUMN_USAGE k
		JOIN information_schema.REFERENTIAL_CONSTRAINTS r
		  ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
		 AND BINARY r.CONSTRAINT_SCHEMA = BINARY k.CONSTRAINT_SCHEMA
		 AND BINARY r.TABLE_NAME = BINARY k.TABLE_NAME
		WHERE k.TABLE_SCHEMA = DATABASE() AND BINARY k.TABLE_SCHEMA = BINARY DATABASE()
		  AND k.REFERENCED_TABLE_NAME IS NOT NULL
		ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`);
	await client.rollback();
	return { schema: database.name, tables, columns, indexes, foreignKeys };
}

export function assembleStructure(rows: CatalogRows): DatabaseStructure {
	const tables = new Map<string, Table>();
	for (const { name, tableType, rowEstimate } of rows.tables) {
		const estimate = rowEstimate == null ? NaN : Number(rowEstimate);
		const view = tableType === "VIEW";
		tables.set(name, {
			name,
			kind: view ? "view" : "base table",
			estimatedRows:
				!view && Number.isFinite(estimate) && estimate >= 0 ? estimate : null,
			columns: [],
			primaryKey: [],
			indexes: [],
			foreignKeys: [],
		});
	}

	for (const {
		tableName,
		name,
		type,
		isNullable,
		defaultValue,
	} of rows.columns) {
		tables.get(tableName)?.columns.push({
			name,
			type,
			nullable: isNullable === "YES",
			default: defaultValue,
		});
	}

	const expressionIndexes = new Map<string, Set<string>>();
	for (const { tableName, name, columnName } of rows.indexes) {
		if (columnName !== null) continue;
		const names = expressionIndexes.get(tableName) ?? new Set<string>();
		names.add(name);
		expressionIndexes.set(tableName, names);
	}
	for (const { tableName, name, columnName, nonUnique } of rows.indexes) {
		const table = tables.get(tableName);
		// shortcut: the port models column indexes only, omit expression indexes until it can describe them.
		if (
			!table ||
			columnName === null ||
			expressionIndexes.get(tableName)?.has(name)
		)
			continue;
		if (name === "PRIMARY") {
			table.primaryKey.push(columnName);
		} else {
			const index = table.indexes.at(-1);
			if (index?.name === name) index.columns.push(columnName);
			else
				table.indexes.push({
					name,
					columns: [columnName],
					unique: Number(nonUnique) === 0,
				});
		}
	}

	for (const {
		tableName,
		name,
		columnName,
		referencedSchema,
		referencedTable,
		referencedColumn,
	} of rows.foreignKeys) {
		const table = tables.get(tableName);
		if (!table) continue;
		const foreignKey = table.foreignKeys.at(-1);
		if (foreignKey?.name === name) {
			foreignKey.columns.push(columnName);
			foreignKey.references.columns.push(referencedColumn);
		} else {
			table.foreignKeys.push({
				name,
				columns: [columnName],
				references: {
					schema: referencedSchema,
					table: referencedTable,
					columns: [referencedColumn],
				},
			});
		}
	}
	return { schemas: [{ name: rows.schema, tables: [...tables.values()] }] };
}
