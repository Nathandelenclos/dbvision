import { expect, it, vi } from "vitest";
import {
	type DatabaseStructure,
	DriverError,
	type ResultSet,
} from "../../target-databases/domain/port.ts";
import {
	cookieFrom,
	credentials,
	post,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";
import { stubDriver } from "../../testing/stub-driver.ts";

const api = "/api/connections";
const sql = " SELECT 1;\n";
const result: ResultSet = {
	columns: [{ name: "value", type: "integer", kind: "number" }],
	rows: [[1]],
	truncated: true,
};

const catalog: DatabaseStructure = {
	schemas: [
		{
			name: "public",
			tables: [
				{
					name: "items",
					kind: "base table",
					estimatedRows: null,
					columns: [
						{ name: "id", type: "integer", nullable: false, default: null },
						{ name: "name", type: "text", nullable: true, default: null },
					],
					primaryKey: [],
					indexes: [],
					foreignKeys: [],
				},
			],
		},
		{ name: "empty", tables: [] },
	],
};

async function setup() {
	const execute = vi.fn(async () => result);
	const introspect = vi.fn(async () => catalog);
	const app = startApp({
		allowSignUp: true,
		createDriver: () => ({ ...stubDriver(), execute, introspect }),
	});
	const cookie = cookieFrom(await signUp(app, credentials("owner")));
	const saved = await post(
		app,
		api,
		{
			name: "Shop",
			engine: "postgres",
			host: "shop.internal",
			port: 5432,
			database: "shop",
			user: "reader",
		},
		cookie,
	);
	expect(saved.status).toBe(201);
	const { id } = (await saved.json()) as { id: string };
	const path = `${api}/${id}`;
	return { app, cookie, path, execute, introspect };
}

it("runs the original SQL with default limits and returns the timed result", async () => {
	const { app, cookie, path, execute } = await setup();
	const response = await post(app, `${path}/query`, { sql }, cookie);

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		...result,
		durationMs: expect.any(Number),
	});
	expect(execute).toHaveBeenCalledExactlyOnceWith(sql, {
		maxRows: 1000,
		timeoutMs: 30_000,
	});
});

it("validates SQL and limit bounds before executing", async () => {
	const { app, cookie, path, execute } = await setup();
	const run = (input: unknown) => post(app, `${path}/query`, input, cookie);
	for (const request of [
		{},
		{ sql: " \r\n" },
		{ sql: "SELECT 1\0" },
		{ sql, maxRows: 0 },
		{ sql, maxRows: 10_001 },
		{ sql, maxRows: 1.5 },
		{ sql, timeoutMs: 999 },
		{ sql, timeoutMs: 300_001 },
		{ sql, timeoutMs: "1000" },
	]) {
		expect((await run(request)).status).toBe(400);
	}
	expect(execute).not.toHaveBeenCalled();
	for (const limits of [
		{ maxRows: 1, timeoutMs: 1000 },
		{ maxRows: 10_000, timeoutMs: 300_000 },
	]) {
		expect((await run({ sql, ...limits })).status).toBe(200);
		expect(execute).toHaveBeenLastCalledWith(sql, limits);
	}
});

it("rejects an oversized body before executing", async () => {
	const { app, cookie, path, execute } = await setup();
	const body = JSON.stringify({ sql: `SELECT '${"x".repeat(1024 * 1024)}'` });
	const response = await app.request(`${path}/query`, {
		method: "POST",
		headers: { "content-type": "application/json", cookie },
		body,
	});

	expect(response.status).toBe(413);
	expect(await response.json()).toEqual({ error: "Request body too large" });
	expect(execute).not.toHaveBeenCalled();
});

it("requires a session and hides missing and foreign connections on both routes", async () => {
	const { app, path, execute, introspect } = await setup();
	const other = cookieFrom(await signUp(app, credentials("other")));
	for (const [method, suffix, body] of [
		["POST", "query", { sql }],
		["GET", "completions", undefined],
	] as const) {
		expect((await send(app, method, `${path}/${suffix}`, body)).status).toBe(
			401,
		);
		for (const connection of [path, `${api}/missing`]) {
			const denied = await send(
				app,
				method,
				`${connection}/${suffix}`,
				body,
				other,
			);
			expect(denied.status).toBe(404);
			expect(await denied.json()).toEqual({ error: "Connection not found" });
		}
	}
	expect(execute).not.toHaveBeenCalled();
	expect(introspect).not.toHaveBeenCalled();
});

it("keeps the engine position and sends the public error message", async () => {
	const { app, cookie, path, execute } = await setup();
	const position = { line: 2, column: 3 };
	execute.mockRejectedValueOnce(
		new DriverError("syntax", "private diagnostic", { position }),
	);

	const response = await post(app, `${path}/query`, { sql }, cookie);

	expect(response.status).toBe(400);
	expect(await response.json()).toEqual({
		error: {
			code: "syntax",
			message: "The database rejected the statement.",
			position,
		},
	});
});

it("answers malformed JSON and hides unexpected diagnostics", async () => {
	const { app, cookie, path, execute } = await setup();
	const malformed = await app.request(`${path}/query`, {
		method: "POST",
		headers: { "content-type": "application/json", cookie },
		body: "{",
	});
	expect(malformed.status).toBe(400);
	expect(await malformed.json()).toEqual({
		error: "Malformed JSON in request body",
	});

	using log = vi.spyOn(console, "error").mockImplementation(() => {});
	execute.mockRejectedValueOnce(new Error("private diagnostic"));
	const failed = await post(app, `${path}/query`, { sql }, cookie);
	expect(failed.status).toBe(500);
	expect(await failed.json()).toEqual({ error: "Internal Server Error" });
	expect(log).toHaveBeenCalledExactlyOnceWith("Query request failed");
});

it("serves qualified names and ordered columns from the existing structure cache", async () => {
	const { app, cookie, path, introspect } = await setup();
	expect(
		(await send(app, "GET", `${path}/structure`, undefined, cookie)).status,
	).toBe(200);

	const response = await send(
		app,
		"GET",
		`${path}/completions`,
		undefined,
		cookie,
	);

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({ "public.items": ["id", "name"] });
	expect(introspect).toHaveBeenCalledOnce();
});
