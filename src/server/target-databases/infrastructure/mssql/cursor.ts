import sql from "mssql";
import { DriverError } from "../../domain/errors.ts";
import type { ExecuteOptions, ResultSet } from "../../domain/port.ts";
import { toDriverError } from "./errors.ts";
import { resultSet } from "./values.ts";

const fastForward = 0x0010;
const readOnly = 0x0001;
const fetchNext = 0x0002;

/**
 * Cursor handles belong to one physical session. Lease it across the three RPCs
 * so a pool of concurrent readers cannot switch sessions between them.
 */
export async function readCursor(
	pool: sql.ConnectionPool,
	statement: string,
	{ maxRows, timeoutMs }: ExecuteOptions,
): Promise<ResultSet> {
	// mssql is pinned: a Request can only run on a borrowed connection through the internal
	// parent protocol below, and cursor.test.ts fails if that shape changes.
	const lease = pool.pool;
	if (!pool.connected || !lease) {
		throw new DriverError("connection", "SQL Server pool is closed");
	}
	const connection = await lease.acquire().promise.catch((error) => {
		throw toDriverError(error, "connection");
	});
	const config = { stream: false, arrayRowMode: true };
	// This is the Request parent protocol used by node-mssql for borrowed sessions.
	const parent = {
		connected: true,
		config,
		acquire(
			_request: sql.Request,
			ready: (
				error: null,
				client: typeof connection,
				settings: typeof config,
			) => void,
		) {
			ready(null, connection, config);
		},
		release() {},
	};
	const request = (requestTimeout = 0) =>
		new sql.Request({
			...parent,
			overrides: { requestTimeout },
		} as unknown as sql.ConnectionPool);

	let cursor: number | undefined;
	let timedOut = false;
	let discard = false;
	let result: ResultSet;
	let cleanupError: unknown;
	let active = request();
	const timer = setTimeout(() => {
		timedOut = true;
		active.cancel();
	}, timeoutMs);

	try {
		const opened = await active
			.output("cursor", sql.Int)
			.input("stmt", sql.NVarChar(sql.MAX), statement)
			.output("scrollopt", sql.Int, fastForward)
			.output("ccopt", sql.Int, readOnly)
			.output("rowcount", sql.Int)
			.execute("sp_cursoropen");
		const handle: unknown = opened.output.cursor;
		if (
			typeof handle !== "number" ||
			!Number.isInteger(handle) ||
			handle === 0
		) {
			discard = true;
			throw new DriverError(
				"other",
				"SQL Server did not return a cursor handle",
			);
		}
		cursor = handle;
		if (timedOut)
			throw new DriverError(
				"timeout",
				"SQL Server statement exceeded its time limit",
			);
		active = request();
		const fetched = await active
			.input("cursor", sql.Int, cursor)
			.input("fetchtype", sql.Int, fetchNext)
			.input("rownum", sql.Int, 0)
			.input("nrows", sql.Int, maxRows + 1)
			.execute<[unknown[]]>("sp_cursorfetch");
		if (timedOut)
			throw new DriverError(
				"timeout",
				"SQL Server statement exceeded its time limit",
			);
		result = resultSet(fetched.recordset, maxRows, true);
	} catch (error) {
		if (error instanceof sql.RequestError) {
			discard ||= error.code === "ECANCEL" || error.code === "ETIMEOUT";
		}
		if (timedOut)
			throw new DriverError(
				"timeout",
				"SQL Server statement exceeded its time limit",
				{ cause: error },
			);
		throw error;
	} finally {
		clearTimeout(timer);
		try {
			if (cursor !== undefined) {
				await request(5_000)
					.input("cursor", sql.Int, cursor)
					.execute("sp_cursorclose");
			}
		} catch (error) {
			discard = true;
			cleanupError = error;
		} finally {
			try {
				// An interrupted RPC can leave cursor state behind on this session.
				if (timedOut || discard) connection.close();
			} finally {
				lease.release(connection);
			}
		}
	}
	if (cleanupError) throw cleanupError;
	return result;
}
