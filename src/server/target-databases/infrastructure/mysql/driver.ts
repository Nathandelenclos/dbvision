import mysql, {
	type ConnectionOptions,
	type ExecuteValues,
	type FieldPacket,
	type PoolConnection,
	type Query,
} from "mysql2";
import { DriverError } from "../../domain/errors.ts";
import type {
	DriverFactory,
	ResultSet,
	ServerConnectionSettings,
} from "../../domain/port.ts";
import { createMysqlConnections, poolOptions } from "./connection.ts";
import { toDriverError } from "./errors.ts";
import { assembleStructure, readCatalog } from "./introspection.ts";
import { pageQuery } from "./page.ts";
import { resultColumns, toValue } from "./values.ts";

const pageTimeoutMs = 30_000;

async function cancelQuery(settings: ConnectionOptions, threadId: number) {
	const connection = mysql.createConnection(settings).promise();
	try {
		await connection.query({ sql: `KILL QUERY ${threadId}`, timeout: 1_000 });
	} finally {
		connection.destroy();
	}
}

async function streamRows(
	client: PoolConnection,
	command: Query,
	maxRows: number,
	timeoutMs: number,
	cancel: (threadId: number) => Promise<void>,
): Promise<ResultSet> {
	const result: ResultSet = { columns: [], rows: [], truncated: false };
	const stream = command.stream({ highWaterMark: 1 });
	// mysql2 detaches the stream's listener when it closes, before KILL can report an error.
	command.on("error", () => {});
	let sawResultSet = false;
	stream.on("fields", (fields: FieldPacket[] | undefined) => {
		if (!fields) return;
		if (sawResultSet) {
			stream.destroy(
				new DriverError("other", "MySQL returned more than one result set"),
			);
			return;
		}
		sawResultSet = true;
		result.columns = resultColumns(fields);
	});
	const read = async () => {
		for await (const row of stream) {
			if (!Array.isArray(row)) continue;
			if (result.rows.length === maxRows) {
				result.truncated = true;
				break;
			}
			result.rows.push(
				row.map((value, index) =>
					toValue(value, result.columns[index]?.kind ?? "other"),
				),
			);
		}
	};
	let timer: ReturnType<typeof setTimeout> | undefined;
	let timedOut = false;
	// mysql2 reports a connection lost mid-statement (server restart, KILL CONNECTION) only on
	// the connection, never on the command, so the statement would hang until the timeout.
	let onClientError: ((error: Error) => void) | undefined;
	try {
		await Promise.race([
			read(),
			new Promise<never>((_, reject) => {
				onClientError = (error) => reject(toDriverError(error, "connection"));
				client.once("error", onClientError);
			}),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => {
					timedOut = true;
					reject(
						new DriverError(
							"timeout",
							"MySQL statement exceeded its time limit",
						),
					);
				}, timeoutMs);
			}),
		]);
		return result;
	} finally {
		clearTimeout(timer);
		if (onClientError) client.off("error", onClientError);
		if (timedOut || result.truncated) {
			// Keep the target connection open until the cancellation is sent, so the ID cannot be reused.
			await cancel(client.threadId).catch(() => {});
		}
		stream.destroy();
	}
}

export const createMysqlDriver: DriverFactory<
	ServerConnectionSettings<"mysql">
> = (settings) => {
	const { withClient, close } = createMysqlConnections(settings);
	const cancel = (threadId: number) =>
		cancelQuery(poolOptions(settings), threadId);

	function read(
		sql: string,
		maxRows: number,
		timeoutMs: number,
		values?: ExecuteValues,
	) {
		return withClient(async (client) => {
			await client.promise().query("START TRANSACTION READ ONLY");
			const query = { sql, rowsAsArray: true };
			const result = await streamRows(
				client,
				values ? client.execute(query, values) : client.query(query),
				maxRows,
				timeoutMs,
				cancel,
			);
			// A capped query may still be unwinding. Closing the connection rolls it back.
			if (!result.truncated) await client.promise().rollback();
			return result;
		}, true);
	}

	return {
		introspect: async () =>
			assembleStructure(
				await withClient((client) => readCatalog(client.promise())),
			),
		readPage: async (table, page) => {
			const { sql, values } = pageQuery(table, page);
			return read(sql, page.limit, pageTimeoutMs, values);
		},
		execute: async (sql, { maxRows, timeoutMs }) => {
			if (!Number.isSafeInteger(maxRows) || maxRows < 1) {
				throw new RangeError("maxRows must be a positive safe integer");
			}
			if (
				!Number.isSafeInteger(timeoutMs) ||
				timeoutMs < 1 ||
				timeoutMs > 2_147_483_647
			) {
				throw new RangeError("timeoutMs must be between 1 and 2147483647");
			}
			return read(sql, maxRows, timeoutMs);
		},
		test: () =>
			withClient(async (client) => {
				await client.promise().query("SELECT 1");
			}),
		close,
	};
};
