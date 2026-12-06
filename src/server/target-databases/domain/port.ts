/**
 * What the rest of the server needs from a target database, whatever its engine (ADR-0010).
 * Target driver libraries live in `../infrastructure/<engine>/` and the shared test helpers.
 */
export interface DatabaseDriver {
	/** Schemas with their tables, base tables and views alike. */
	introspect(): Promise<DatabaseStructure>;
	/**
	 * Reads one page of a table or view, in a read-only transaction. Sorts and filters
	 * are values, never SQL text. `truncated` is true when rows follow this page.
	 * `structure`, when present, is the cached introspection for this table.
	 */
	readPage(
		table: TableRef,
		page: PageRequest,
		structure?: Table,
	): Promise<ResultSet>;
	/**
	 * Runs one SQL statement in a read-only transaction that is then rolled back, so the
	 * engine refuses any write. Returns at most `maxRows` rows; `truncated` says more exist.
	 */
	execute(sql: string, options: ExecuteOptions): Promise<ResultSet>;
	/** Opens a connection and runs a trivial query. */
	test(): Promise<void>;
	/** Closes every open connection. The driver opens new ones if used again. */
	close(): Promise<void>;
}

// How every method of the port fails. Other slices import it from here, with the port.
export {
	DriverError,
	type DriverErrorCode,
	driverErrorMessages,
} from "./errors.ts";

/** Builds a driver for one connection. Connects lazily, on first use. */
export type DriverFactory<
	Settings extends ConnectionSettings = ConnectionSettings,
> = (settings: Settings) => DatabaseDriver;

/** `require` encrypts the connection. `verify-full` also verifies the certificate and host. */
export type SslMode = "disable" | "require" | "verify-full";

export type ServerEngine = "postgres" | "mysql" | "mssql";

export interface ServerConnectionSettings<
	E extends ServerEngine = ServerEngine,
> {
	readonly engine: E;
	readonly host: string;
	readonly port: number;
	readonly database: string;
	readonly user: string;
	readonly password: string | null;
	readonly ssl: SslMode;
}

export type ConnectionSettings =
	| ServerConnectionSettings
	| {
			readonly engine: "sqlite";
			/** Path under DBVISION_SQLITE_DIR. SQLite is disabled when the directory is unset. */
			readonly file: string;
	  };

export type Engine = ConnectionSettings["engine"];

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
	/** Non-negative row estimate, or null when unavailable or for a view. */
	estimatedRows: number | null;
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

export interface TableRef {
	schema: string;
	name: string;
}

export interface PageRequest {
	limit: number;
	offset: number;
	/** Server-assigned PostgreSQL statement timeout override, in milliseconds. */
	timeoutMs?: number;
	orderBy?: Sort[];
	/** Combined with AND. */
	filters?: Filter[];
}

export interface Sort {
	column: string;
	direction: "asc" | "desc";
}

export type Filter =
	| {
			column: string;
			operator: "eq" | "ne" | "lt" | "lte" | "gt" | "gte";
			value: string | number | boolean;
	  }
	/** SQL LIKE pattern, matched against the column as text. */
	| { column: string; operator: "like"; value: string }
	| { column: string; operator: "is-null" | "is-not-null" };

export interface ExecuteOptions {
	/** Positive integer. */
	maxRows: number;
	/** Positive integer, in milliseconds. The engine cancels the statement after it. */
	timeoutMs: number;
}

/** Rows as arrays, in the order of `columns`, with JSON-safe values. */
export interface ResultSet {
	columns: ResultColumn[];
	rows: Value[][];
	/** True when rows were left out: past `maxRows`, or after the requested page. */
	truncated: boolean;
}

export interface ResultColumn {
	name: string;
	/** Type name as the engine reports it. */
	type: string;
	kind: ColumnKind;
}

/**
 * What a column's values are, whatever the engine, so clients format them without parsing
 * engine type names. `bigint` and `decimal` values are strings, `date`, `datetime` and `time`
 * values are ISO 8601 strings, `binary` values are base64 strings. `other` covers the rest
 * (arrays, intervals, enums, geometry and so on).
 * Special values stay strings as the engine writes them: `NaN`, `Infinity` and `-Infinity` in
 * `number` and `decimal` columns, `infinity`, `-infinity` and BC dates in date and time columns.
 */
export type ColumnKind =
	| "number"
	| "bigint"
	| "decimal"
	| "text"
	| "boolean"
	| "date"
	| "datetime"
	| "time"
	| "json"
	| "binary"
	| "uuid"
	| "other";

/**
 * A value as JSON can carry it without loss: integers beyond 2^53 and exact decimals are
 * strings, dates and times are ISO 8601 strings, binary data is a base64 string.
 */
export type Value =
	| string
	| number
	| boolean
	| null
	| Value[]
	| { [key: string]: Value };
