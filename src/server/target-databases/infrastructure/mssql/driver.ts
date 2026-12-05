import sql from "mssql";
import type {
	DriverFactory,
	ServerConnectionSettings,
} from "../../domain/port.ts";
import { readCursor } from "./cursor.ts";
import { toDriverError } from "./errors.ts";
import { createPermissionCheck } from "./grants.ts";
import { readStructure } from "./introspection.ts";
import { pageQuery, qualifiedName } from "./page.ts";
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

const primaryKeyQuery = `
	SELECT c.name
	FROM sys.indexes AS i
	JOIN sys.index_columns AS k ON i.object_id = k.object_id AND i.index_id = k.index_id
	JOIN sys.columns AS c ON c.object_id = k.object_id AND c.column_id = k.column_id
	WHERE i.object_id = OBJECT_ID(@table) AND i.is_primary_key = 1 AND k.key_ordinal > 0
	ORDER BY k.key_ordinal`;

export const createMssqlDriver: DriverFactory<
	ServerConnectionSettings<"mssql">
> = (settings) => {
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
		introspect: () => withPool(readStructure),
		readPage: async (table, page) => {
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
				const key = page.orderBy?.length
					? []
					: (
							await pool
								.request()
								.input("table", sql.NVarChar, qualifiedName(table))
								.query<{ name: string }>(primaryKeyQuery)
						).recordset.map(({ name }) => name);
				const { text, parameters } = pageQuery(table, page, key);
				const request = pool
					.request()
					.input("offset", sql.BigInt, page.offset)
					.input("count", sql.Int, page.limit + 1);
				request.arrayRowMode = true;
				for (const [name, value] of Object.entries(parameters))
					request.input(name, value);
				return resultSet(
					(await request.query<[unknown[]]>(text)).recordset,
					page.limit,
				);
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
