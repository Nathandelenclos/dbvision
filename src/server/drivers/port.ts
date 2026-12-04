/**
 * What the rest of the server needs from a target database, whatever its engine (ADR-0010).
 * Adapters live in `./<engine>/`; nothing outside `src/server/drivers/` imports a driver library.
 */
export interface DatabaseDriver {
	/** Schemas with their tables, base tables and views alike. */
	introspect(): Promise<DatabaseStructure>;
	/** Opens a connection and runs a trivial query. */
	test(): Promise<void>;
	/** Closes every open connection. The driver opens new ones if used again. */
	close(): Promise<void>;
}

/** Builds a driver for one connection. Connects lazily, on first use. */
export type DriverFactory = (settings: ConnectionSettings) => DatabaseDriver;

export interface ConnectionSettings {
	host: string;
	port: number;
	database: string;
	user: string;
	password: string;
}

export interface DatabaseStructure {
	schemas: Schema[];
}

export interface Schema {
	name: string;
	tables: Table[];
}

/** A table in the SQL sense, as in `information_schema.tables`: a base table or a view. */
export interface Table {
	name: string;
	/** Base tables include partitioned and foreign tables; views include materialized views. */
	kind: "base table" | "view";
	columns: Column[];
	/** Column names in key order; empty when the table has none. */
	primaryKey: string[];
	/** Indexes other than the primary key. */
	indexes: Index[];
	foreignKeys: ForeignKey[];
}

export interface Column {
	name: string;
	/** Type name as the engine reports it, for example `character varying(100)`. */
	type: string;
	nullable: boolean;
	/** Default expression as the engine reports it, or null. */
	default: string | null;
}

export interface Index {
	name: string;
	columns: string[];
	unique: boolean;
}

export interface ForeignKey {
	name: string;
	columns: string[];
	references: { schema: string; table: string; columns: string[] };
}
