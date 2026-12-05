import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import mysql from "mysql2";
import { afterEach, expect, it, vi } from "vitest";
import { createMysqlDriver } from "./driver.ts";

vi.mock("mysql2", { spy: true });

const settings = {
	engine: "mysql",
	host: "mysql.example.test",
	port: 3306,
	database: "shop",
	user: "dbvision",
	password: null,
	ssl: "disable",
} as const;

function setup(rows?: number[][], globalGrant = "USAGE") {
	const sessionQuery = vi.fn((sql: unknown) =>
		Promise.resolve(
			typeof sql === "object"
				? [[[`GRANT ${globalGrant} ON *.* TO \`dbvision\`@\`%\``]]]
				: [[{ Variable_name: "activate_all_roles_on_login", Value: "OFF" }]],
		),
	);
	const rollback = vi.fn().mockResolvedValue(undefined);
	const source = new Readable({
		objectMode: true,
		read() {
			if (!rows) return;
			this.emit("fields", [{ name: "id", columnType: mysql.Types.LONG }]);
			for (const row of rows) this.push(row);
			this.push(null);
		},
	});
	const destroy = vi.fn();
	const command = Object.assign(new EventEmitter(), { stream: () => source });
	const query = vi.fn(() => command);
	const execute = vi.fn(() => command);
	const client = Object.assign(new EventEmitter(), {
		promise: () => ({ query: sessionQuery, rollback }),
		query,
		execute,
		destroy,
		threadId: 7,
	});
	vi.mocked(mysql.createPool).mockImplementation(
		() =>
			({
				getConnection: (
					callback: (error: null, value: typeof client) => void,
				) => callback(null, client),
			}) as unknown as ReturnType<typeof mysql.createPool>,
	);
	const kill = vi.fn().mockResolvedValue(undefined);
	kill.mockImplementation(async () =>
		command.emit("error", new Error("Query interrupted")),
	);
	vi.mocked(mysql.createConnection).mockImplementation(
		() =>
			({
				promise: () => ({ query: kill, destroy: vi.fn() }),
			}) as unknown as ReturnType<typeof mysql.createConnection>,
	);
	return {
		query,
		execute,
		sessionQuery,
		rollback,
		kill,
		destroy,
		client,
		source,
	};
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("refuses a connection with FILE before any user SQL runs", async () => {
	const { query, destroy } = setup([[1]], "FILE");
	const driver = createMysqlDriver(settings);
	await expect(driver.test()).rejects.toMatchObject({
		code: "permission",
		message: expect.stringContaining("FILE"),
	});
	await expect(
		driver.execute("SELECT 1", { maxRows: 1, timeoutMs: 1000 }),
	).rejects.toMatchObject({ code: "permission" });
	expect(query).not.toHaveBeenCalled();
	expect(destroy).toHaveBeenCalledTimes(2);
});

it("runs a single user query in a read-only transaction and caps its stream", async () => {
	const { query, sessionQuery, kill, destroy, rollback } = setup([[1], [2]]);
	const result = await createMysqlDriver(settings).execute(
		"SELECT id FROM items",
		{ maxRows: 1, timeoutMs: 1000 },
	);
	expect(sessionQuery.mock.calls).toEqual([
		[
			"SHOW GLOBAL VARIABLES WHERE Variable_name IN ('activate_all_roles_on_login', 'partial_revokes')",
		],
		["SET ROLE ALL"],
		[{ sql: "SHOW GRANTS", rowsAsArray: true }],
		["SET ROLE DEFAULT"],
		["SET SESSION TRANSACTION READ ONLY"],
		["START TRANSACTION READ ONLY"],
	]);
	expect(query).toHaveBeenCalledWith({
		sql: "SELECT id FROM items",
		rowsAsArray: true,
	});
	expect(result).toEqual({
		columns: [{ name: "id", type: "int", kind: "number" }],
		rows: [[1]],
		truncated: true,
	});
	expect(kill).toHaveBeenCalledWith(
		expect.objectContaining({ sql: "KILL QUERY 7" }),
	);
	expect(rollback).not.toHaveBeenCalled();
	expect(destroy).toHaveBeenCalledOnce();
});

it("runs a page as a prepared statement and rolls back", async () => {
	const { execute, rollback, kill } = setup([[1]]);
	const result = await createMysqlDriver(settings).readPage(
		{ schema: "shop", name: "items" },
		{ limit: 1, offset: 0 },
	);
	expect(execute).toHaveBeenCalledWith(
		{ sql: "SELECT * FROM `shop`.`items` LIMIT ? OFFSET ?", rowsAsArray: true },
		expect.any(Array),
	);
	expect(result).toMatchObject({ rows: [[1]], truncated: false });
	expect(rollback).toHaveBeenCalledOnce();
	expect(kill).not.toHaveBeenCalled();
});

it("cancels a timed-out statement and discards the connection", async () => {
	vi.useFakeTimers();
	const { kill, destroy } = setup();
	const pending = createMysqlDriver(settings).execute("SELECT id FROM items", {
		maxRows: 1,
		timeoutMs: 100,
	});
	const check = expect(pending).rejects.toMatchObject({ code: "timeout" });
	await vi.advanceTimersByTimeAsync(100);
	await check;
	expect(kill).toHaveBeenCalledWith(
		expect.objectContaining({ sql: "KILL QUERY 7" }),
	);
	expect(destroy).toHaveBeenCalledOnce();
});

it("keeps the timeout when an interrupted SLEEP returns a row", async () => {
	vi.useFakeTimers();
	const { kill, source, rollback, destroy } = setup();
	kill.mockImplementationOnce(async () => {
		source.push([1]);
		source.push(null);
	});
	const pending = createMysqlDriver(settings).execute("SELECT SLEEP(2)", {
		maxRows: 100,
		timeoutMs: 200,
	});
	const check = expect(pending).rejects.toMatchObject({
		name: "DriverError",
		code: "timeout",
	});
	await vi.advanceTimersByTimeAsync(200);
	await check;
	expect(kill).toHaveBeenCalledOnce();
	expect(rollback).not.toHaveBeenCalled();
	expect(destroy).toHaveBeenCalledOnce();
});

it("fails with the connection code when the connection drops mid-statement", async () => {
	const { client, kill, destroy } = setup();
	const pending = createMysqlDriver(settings).execute("SELECT SLEEP(60)", {
		maxRows: 1,
		timeoutMs: 60_000,
	});
	await vi.waitFor(() => expect(client.listenerCount("error")).toBe(1));
	client.emit(
		"error",
		Object.assign(new Error("lost"), { code: "PROTOCOL_CONNECTION_LOST" }),
	);
	await expect(pending).rejects.toMatchObject({ code: "connection" });
	expect(client.listenerCount("error")).toBe(0);
	expect(kill).not.toHaveBeenCalled();
	expect(destroy).toHaveBeenCalledOnce();
});
