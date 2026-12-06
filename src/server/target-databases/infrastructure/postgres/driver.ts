import pg from "pg";
import { DriverError } from "../../domain/errors.ts";
import type {
	DatabaseDriver,
	DriverFactory,
	ServerConnectionSettings,
	SslMode,
} from "../../domain/port.ts";
import { isDatabaseFailure, statementError, toDriverError } from "./errors.ts";
import { assembleStructure, readCatalog } from "./introspection.ts";
import { pageQuery } from "./page.ts";
import { toResultSet, types } from "./values.ts";

const pageTimeoutMs = 30_000;

/** Rows as arrays, through the extended query protocol, which accepts one statement only. */
type Statement = pg.QueryArrayConfig & { queryMode: "extended" };

function statement(text: string, values: unknown[] = []): Statement {
	return { text, values, rowMode: "array", types, queryMode: "extended" };
}

type RawResult = {
	fields: pg.FieldDef[];
	rows: unknown[][];
	typeNames: string[];
};

/**
 * Runs `work` in a READ ONLY transaction with a statement timeout, then rolls back. Date and
 * interval output settings are local to the transaction, so no setting outlives it.
 */
async function readOnly<T>(
	client: pg.ClientBase,
	timeoutMs: number,
	work: () => Promise<T>,
): Promise<T> {
	await client.query("BEGIN READ ONLY");
	try {
		await client.query(
			`SELECT set_config('statement_timeout', $1, true), set_config('TimeZone', 'UTC', true),
				set_config('DateStyle', 'ISO', true), set_config('IntervalStyle', 'iso_8601', true)`,
			[String(timeoutMs)],
		);
		const result = await work();
		await client.query("ROLLBACK");
		return result;
	} catch (error) {
		// Report the failure of `work`, not a ROLLBACK that fails on the same broken connection.
		await client.query("ROLLBACK").catch(() => {});
		throw error;
	}
}

/** Runs a query and names the types of its columns, as format_type writes them. */
async function run(
	client: pg.ClientBase,
	query: Statement,
	userStatement = false,
): Promise<RawResult> {
	const { fields, rows } = await client.query(query).catch((error: unknown) => {
		throw userStatement ? statementError(error, query.text) : error;
	});
	if (fields.length === 0) return { fields, rows, typeNames: [] };
	const names = await client.query<{ name: string }>(
		`SELECT format_type(f.type, f.modifier) AS name
			FROM unnest($1::oid[], $2::int4[]) WITH ORDINALITY AS f(type, modifier, position)
			ORDER BY f.position`,
		[
			fields.map((field) => field.dataTypeID),
			fields.map((field) => field.dataTypeModifier),
		],
	);
	return { fields, rows, typeNames: names.rows.map((row) => row.name) };
}

// What DECLARE raises for a statement it cannot hold: a syntax error for anything but SELECT
// and VALUES, feature_not_supported for a SELECT with a data-modifying WITH.
const notACursor = new Set(["42601", "0A000"]);
const cursorPrefix = "DECLARE dbvision_cursor NO SCROLL CURSOR FOR ";

/**
 * Runs user SQL through a server-side cursor and fetches `maxRows + 1` rows, so the server
 * never holds more. Statements DECLARE refuses (SHOW, EXPLAIN, writes) run as they are, still
 * inside the read-only transaction; their rows are capped after they arrive.
 */
async function runCapped(
	client: pg.ClientBase,
	sql: string,
	maxRows: number,
): Promise<RawResult> {
	await client.query("SAVEPOINT dbvision_cursor");
	try {
		await client.query(statement(`${cursorPrefix}${sql}`));
	} catch (error) {
		if (
			!(error instanceof pg.DatabaseError && notACursor.has(error.code ?? ""))
		) {
			throw statementError(error, sql, cursorPrefix.length);
		}
		await client.query("ROLLBACK TO SAVEPOINT dbvision_cursor");
		return run(client, statement(sql), true);
	}
	return run(
		client,
		statement(`FETCH FORWARD ${maxRows + 1} FROM dbvision_cursor`),
	);
}

function requireInteger(name: string, value: number, min: number, max: number) {
	if (!Number.isSafeInteger(value) || value < min || value > max) {
		throw new RangeError(
			`${name} must be an integer from ${min} to ${max}, got ${value}`,
		);
	}
}

const sslOptions: Record<SslMode, pg.PoolConfig["ssl"]> = {
	disable: false,
	require: { rejectUnauthorized: false },
	"verify-full": true,
};

/** PostgreSQL adapter of the DatabaseDriver port, on a `pg` pool created on first use. */
export const createPostgresDriver: DriverFactory<
	ServerConnectionSettings<"postgres">
> = (settings) => {
	let pool: pg.Pool | undefined;
	const probes = new Set<pg.PoolClient>();

	function connection(): pg.Pool {
		if (!pool) {
			pool = new pg.Pool({
				host: settings.host,
				port: settings.port,
				database: settings.database,
				user: settings.user,
				// An undefined password would make `pg` fall back to PGPASSWORD and ~/.pgpass,
				// sending the server's own credentials to whatever host the user entered.
				password: settings.password ?? (() => ""),
				ssl: sslOptions[settings.ssl],
				max: 5,
				// Idle connections close after 30 s; the pool reopens them when needed.
				idleTimeoutMillis: 30_000,
				connectionTimeoutMillis: 10_000,
				application_name: "dbvision",
			});
			// An idle connection that breaks (server restart, network) emits here. Without a
			// listener Node exits; the next query on the pool reports the failure instead.
			pool.on("error", () => {});
		}
		return pool;
	}

	/**
	 * Runs `work` on one pooled connection. Failures of the database become DriverErrors;
	 * anything else, such as a TypeError, is a bug and propagates as it is. The connection is
	 * closed rather than returned to the pool after a failure, or in discard mode.
	 */
	async function withClient<T>(
		work: (client: pg.PoolClient) => Promise<T>,
		mode: "reuse" | "discard" | "probe" = "reuse",
	): Promise<T> {
		let owner: pg.Pool;
		let client: pg.PoolClient;
		try {
			owner = connection();
			client = await owner.connect();
		} catch (error) {
			throw isDatabaseFailure(error)
				? toDriverError(error, "connection")
				: error;
		}
		if (mode === "probe") probes.add(client);
		let failed = false;
		try {
			if (mode === "probe" && owner !== pool)
				throw new DriverError("connection", "The probe was closed.");
			return await work(client);
		} catch (error) {
			failed = true;
			throw isDatabaseFailure(error) ? toDriverError(error) : error;
		} finally {
			if (mode !== "probe" || probes.delete(client))
				client.release(mode === "discard" || failed);
		}
	}

	const driver: DatabaseDriver = {
		introspect: async () => assembleStructure(await withClient(readCatalog)),
		readPage: async (table, page) => {
			requireInteger("limit", page.limit, 1, Number.MAX_SAFE_INTEGER);
			requireInteger("offset", page.offset, 0, Number.MAX_SAFE_INTEGER);
			const query = pageQuery(table, page);
			const timeoutMs = page.timeoutMs ?? pageTimeoutMs;
			requireInteger("timeoutMs", timeoutMs, 1, 2_147_483_647);
			const { fields, rows, typeNames } = await withClient((client) =>
				readOnly(client, timeoutMs, () =>
					run(client, statement(query.text, query.values)),
				),
			);
			return toResultSet(fields, rows, typeNames, page.limit);
		},
		execute: async (sql, { maxRows, timeoutMs }) => {
			// FETCH reads maxRows + 1 and statement_timeout takes a 32-bit integer.
			requireInteger("maxRows", maxRows, 1, 2_147_483_646);
			requireInteger("timeoutMs", timeoutMs, 1, 2_147_483_647);
			// User SQL can leave session state that ROLLBACK keeps: advisory locks, prepared
			// statements, LISTEN. The connection is discarded so the next caller gets none of it.
			const { fields, rows, typeNames } = await withClient(
				(client) =>
					readOnly(client, timeoutMs, () => runCapped(client, sql, maxRows)),
				"discard",
			);
			return toResultSet(fields, rows, typeNames, maxRows);
		},
		test: () =>
			withClient(async (client) => {
				await client.query("SELECT 1");
			}, "probe"),
		close: async () => {
			const closing = pool;
			pool = undefined;
			// pg-pool waits for checked-out clients. Destroy active probes before draining it.
			for (const client of probes) client.release(true);
			probes.clear();
			await closing?.end();
		},
	};
	return driver;
};
