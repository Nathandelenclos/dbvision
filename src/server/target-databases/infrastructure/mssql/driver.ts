import sql from "mssql";
import type {
	DriverFactory,
	ServerConnectionSettings,
	Table,
} from "../../domain/port.ts";
import { readCursor } from "./cursor.ts";
import { toDriverError } from "./errors.ts";
import { createPermissionCheck } from "./grants.ts";
import { readStructure } from "./introspection.ts";
import { type PageColumn, pageQuery, qualifiedName } from "./page.ts";
import { resultSet } from "./values.ts";

const maxInt = 2_147_483_647;

export function poolConfig(
	settings: ServerConnectionSettings<"mssql">,
): sql.config {
	return {
		server: settings.host,
		port: settings.port,
		database: settings.database,
		user: settings.user,
		password: settings.password ?? "",
		options: {
			encrypt: settings.ssl !== "disable",
			trustServerCertificate: settings.ssl === "require",
			language: "us_english",
			useUTC: true,
		},
		pool: { max: 5, idleTimeoutMillis: 30_000 },
		validateConnection: "socket",
		connectionTimeout: 10_000,
		requestTimeout: 30_000,
		beforeConnect(connection) {
			// Tedious reports the login token, then creates an ELOGIN error without its number.
			let first: { number: number; lineNumber: number } | undefined;
			const remember = ({
				number,
				lineNumber,
			}: {
				number: number;
				lineNumber: number;
			}) => {
				first ??= { number, lineNumber };
			};
			connection.on("errorMessage", remember);
			connection.prependOnceListener("connect", (error: Error | undefined) => {
				connection.removeListener("errorMessage", remember);
				if (error && first) Object.assign(error, first);
			});
		},
	};
}

const columnsQuery = `
	SELECT c.name, TYPE_NAME(c.system_type_id) AS type, k.key_ordinal AS keyOrdinal
	FROM sys.columns AS c
	LEFT JOIN (
		SELECT ic.column_id, ic.key_ordinal
		FROM sys.indexes AS i
		JOIN sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
		WHERE i.object_id = OBJECT_ID(@table) AND i.is_primary_key = 1 AND ic.key_ordinal > 0
	) AS k ON k.column_id = c.column_id
	WHERE c.object_id = OBJECT_ID(@table) AND c.is_hidden = 0
	ORDER BY c.column_id`;

export const createMssqlDriver: DriverFactory<
	ServerConnectionSettings<"mssql">
> = (settings) => {
	// Retain the SQL Server system types for as long as the structure cache holds the table.
	const pageColumns = new WeakMap<Table, PageColumn[]>();
	let state:
		| {
				connected: Promise<sql.ConnectionPool>;
				assertReadOnly: ReturnType<typeof createPermissionCheck>;
		  }
		| undefined;

	async function withPool<T>(
		work: (pool: sql.ConnectionPool) => Promise<T>,
		probe = false,
	) {
		if (!state) {
			const pool = new sql.ConnectionPool(poolConfig(settings));
			// Requests surface failures themselves. An idle socket error must not crash the server.
			pool.on("error", () => {});
			state = {
				connected: pool.connect(),
				assertReadOnly: createPermissionCheck(pool),
			};
		}
		const active = state;
		const pool = await active.connected.catch((error) => {
			if (state === active) state = undefined;
			throw toDriverError(error, "connection");
		});
		try {
			await active.assertReadOnly(probe);
			return await work(pool);
		} catch (error) {
			throw toDriverError(error);
		}
	}

	return {
		introspect: () => withPool((pool) => readStructure(pool, pageColumns)),
		readPage: async (table, page, structure) => {
			if (
				!Number.isSafeInteger(page.limit) ||
				page.limit < 1 ||
				page.limit >= maxInt
			)
				throw new RangeError(
					"limit must be a positive SQL Server integer with room for one extra row",
				);
			if (!Number.isSafeInteger(page.offset) || page.offset < 0)
				throw new RangeError("offset must be a non-negative safe integer");
			return withPool(async (pool) => {
				const cached = structure && pageColumns.get(structure);
				const columns = cached?.length
					? cached
					: (
							await pool
								.request()
								.input("table", sql.NVarChar, qualifiedName(table))
								.query<PageColumn>(columnsQuery)
						).recordset;
				const { text, parameters, exact } = pageQuery(table, page, columns);
				const request = pool
					.request()
					.input("offset", sql.BigInt, page.offset)
					.input("count", sql.Int, page.limit + 1);
				request.arrayRowMode = true;
				for (const [name, value] of Object.entries(parameters))
					request.input(name, value);
				const result = resultSet(
					(await request.query<[unknown[]]>(text)).recordset,
					page.limit,
				);
				// The server sent these as text. Report the column type the table declares.
				return {
					...result,
					columns: result.columns.map((column, index) => {
						const type = exact.get(index);
						return type ? { name: column.name, type, kind: "decimal" } : column;
					}),
				};
			});
		},
		execute: async (statement, options) => {
			const { maxRows, timeoutMs } = options;
			if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows >= maxInt)
				throw new RangeError(
					"maxRows must be a positive SQL Server integer with room for one extra row",
				);
			if (
				!Number.isSafeInteger(timeoutMs) ||
				timeoutMs < 1 ||
				timeoutMs > maxInt
			)
				throw new RangeError("timeoutMs must be between 1 and 2147483647");
			return withPool((pool) => readCursor(pool, statement, options));
		},
		test: () => withPool(async () => {}, true),
		async close() {
			const closing = state;
			state = undefined;
			const pool = await closing?.connected.catch(() => undefined);
			await pool?.close();
		},
	};
};
