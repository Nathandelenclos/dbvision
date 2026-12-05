import { EventEmitter } from "node:events";
import sql from "mssql";
import { afterEach, expect, it, vi } from "vitest";
import { readCursor } from "./cursor.ts";

function fixture() {
	const connection = { close: vi.fn() };
	const acquire = vi.fn(() => ({ promise: Promise.resolve(connection) }));
	const release = vi.fn();
	const pool = {
		connected: true,
		pool: { acquire, release },
	} as unknown as sql.ConnectionPool;
	const rows = Object.assign(
		[
			[1, 1],
			[2, 1],
		],
		{
			columns: [
				{ name: "id", type: sql.Int },
				{ name: "rowstat", type: sql.Int },
			],
		},
	);
	const prototype: { execute: (name: string) => Promise<unknown> } =
		sql.Request.prototype;
	const execute = vi
		.spyOn(prototype, "execute")
		.mockResolvedValueOnce({ output: { cursor: 9 } })
		.mockResolvedValueOnce({ recordset: rows })
		.mockResolvedValue({});
	const args = (index: number) =>
		(execute.mock.contexts[index] as sql.Request | undefined)?.parameters;
	return { connection, pool, acquire, release, execute, args };
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it("borrows and returns a physical connection through the installed mssql pool", async () => {
	type Connection = Parameters<NonNullable<sql.config["beforeConnect"]>>[0];
	type Rpc = Parameters<Connection["callProcedure"]>[0];
	const events = new EventEmitter();
	const physical = Object.assign(events, {
		closed: false,
		close() {
			this.closed = true;
			events.emit("end");
		},
		callProcedure: vi.fn((request: Rpc) => {
			request.callback(new Error("Cursor refused"));
		}),
	});
	const pool = new sql.ConnectionPool({
		server: "unused",
		validateConnection: false,
	});
	const factory = pool as unknown as { _poolCreate(): Promise<unknown> };
	vi.spyOn(factory, "_poolCreate")
		.mockResolvedValueOnce({ closed: true })
		.mockResolvedValueOnce(physical);
	try {
		await pool.connect();
		await expect(
			readCursor(pool, "SELECT 1", { maxRows: 1, timeoutMs: 100 }),
		).rejects.toThrow("Cursor refused");
		expect(physical.callProcedure).toHaveBeenCalledOnce();
		expect(pool.available).toBe(1);
		expect(physical.closed).toBe(false);
	} finally {
		await pool.close();
	}
});

it("leases one session and binds the SQL and three cursor RPCs", async () => {
	const { connection, pool, acquire, release, execute, args } = fixture();
	await expect(
		readCursor(pool, "SELECT id FROM dbo.shop", { maxRows: 1, timeoutMs: 100 }),
	).resolves.toEqual({
		rows: [[1]],
		columns: [{ name: "id", type: "int", kind: "number" }],
		truncated: true,
	});
	expect(acquire).toHaveBeenCalledOnce();
	expect(execute.mock.calls).toEqual([
		["sp_cursoropen"],
		["sp_cursorfetch"],
		["sp_cursorclose"],
	]);
	expect(args(0)?.stmt?.value).toBe("SELECT id FROM dbo.shop");
	expect(args(1)?.nrows?.value).toBe(2);
	expect(args(2)?.cursor?.value).toBe(9);
	expect(release).toHaveBeenCalledWith(connection);
	expect(connection.close).not.toHaveBeenCalled();
});

it("cancels the active request at the deadline and closes an opened cursor", async () => {
	vi.useFakeTimers();
	const { pool, execute, release, connection } = fixture();
	execute.mockReset();
	execute.mockResolvedValueOnce({ output: { cursor: 12 } });
	let rejectFetch: (error: Error) => void = () => {};
	execute.mockImplementationOnce(
		() =>
			new Promise((_resolve, reject) => {
				rejectFetch = reject;
			}),
	);
	execute.mockResolvedValueOnce({});
	const cancel = vi
		.spyOn(sql.Request.prototype, "cancel")
		.mockImplementation(() => {
			rejectFetch(new sql.RequestError("Canceled", "ECANCEL"));
		});
	const result = expect(
		readCursor(pool, "SELECT 1", { maxRows: 1, timeoutMs: 200 }),
	).rejects.toMatchObject({ code: "timeout" });
	await vi.advanceTimersByTimeAsync(200);
	await result;
	expect(cancel).toHaveBeenCalledOnce();
	expect(cancel.mock.contexts[0]).toBe(execute.mock.contexts[1]);
	expect(execute).toHaveBeenLastCalledWith("sp_cursorclose");
	expect(connection.close).toHaveBeenCalledOnce();
	expect(release).toHaveBeenCalledWith(connection);
});

it.each([102, 229, 16937, 16938])(
	"returns the session to the pool when the server refuses cursor open (%i)",
	async (number) => {
		const { pool, connection, execute, release } = fixture();
		const refused = Object.assign(new sql.RequestError("Cursor refused"), {
			number,
		});
		execute.mockReset().mockRejectedValueOnce(refused);
		await expect(
			readCursor(pool, "SELECT 1", { maxRows: 1, timeoutMs: 100 }),
		).rejects.toBe(refused);
		expect(connection.close).not.toHaveBeenCalled();
		expect(release).toHaveBeenCalledExactlyOnceWith(connection);
	},
);

it.each(["ECANCEL", "ETIMEOUT"] as const)(
	"discards the session when cursor open fails with %s",
	async (code) => {
		const { pool, connection, execute, release } = fixture();
		const failed = new sql.RequestError("Cursor interrupted", code);
		execute.mockReset().mockRejectedValueOnce(failed);
		await expect(
			readCursor(pool, "SELECT 1", { maxRows: 1, timeoutMs: 100 }),
		).rejects.toBe(failed);
		expect(connection.close).toHaveBeenCalledOnce();
		expect(release).toHaveBeenCalledExactlyOnceWith(connection);
	},
);

it("discards a session if the handle is lost", async () => {
	const { pool, connection, execute, release } = fixture();
	execute.mockReset().mockResolvedValueOnce({ output: {} });
	await expect(
		readCursor(pool, "SELECT 1", { maxRows: 1, timeoutMs: 100 }),
	).rejects.toMatchObject({ code: "other" });
	expect(execute).toHaveBeenCalledOnce();
	expect(connection.close).toHaveBeenCalledOnce();
	expect(release).toHaveBeenCalledWith(connection);
});

it("keeps the query failure if cursor cleanup also fails", async () => {
	const { pool, connection, execute, release } = fixture();
	const denied = new sql.RequestError("Denied");
	execute
		.mockReset()
		.mockResolvedValueOnce({ output: { cursor: 12 } })
		.mockRejectedValueOnce(denied)
		.mockRejectedValueOnce(new sql.RequestError("Connection lost"));
	await expect(
		readCursor(pool, "SELECT 1", { maxRows: 1, timeoutMs: 100 }),
	).rejects.toBe(denied);
	expect(connection.close).toHaveBeenCalledOnce();
	expect(release).toHaveBeenCalledWith(connection);
});
