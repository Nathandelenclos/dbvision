import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createSecretBox } from "./crypto/secret-box.ts";
import { openDatabase } from "./db/index.ts";
import {
	cookieFrom,
	credentials,
	newDataDir,
	post,
	send,
	signUp,
	startApp,
} from "./testing/app.ts";
import { stubDriver } from "./testing/stub-driver.ts";

const connections = "/api/connections";

async function setup() {
	const dataDir = newDataDir();
	const secretBox = createSecretBox(randomBytes(32));
	const app = startApp({
		dataDir,
		secretBox,
		allowSignUp: true,
		createDriver: () => ({
			...stubDriver(),
			execute: async () => ({ columns: [], rows: [], truncated: false }),
		}),
	});
	const owner = cookieFrom(await signUp(app, credentials("owner")));
	const other = cookieFrom(await signUp(app, credentials("other")));
	async function save(cookie: string, name: string) {
		const response = await post(
			app,
			connections,
			{
				name,
				engine: "postgres",
				host: "db.internal",
				port: 5432,
				database: name,
				user: "reader",
			},
			cookie,
		);
		expect(response.status).toBe(201);
		return ((await response.json()) as { id: string }).id;
	}
	const id = await save(owner, "first");
	const alternate = await save(owner, "second");
	const foreign = await save(other, "third");
	async function run(cookie: string, connectionId: string, sql: string) {
		expect(
			(await post(app, `${connections}/${connectionId}/query`, { sql }, cookie))
				.status,
		).toBe(200);
	}
	function history(
		cookie: string,
		connectionId: string,
		params: Record<string, string> = {},
	) {
		const search = new URLSearchParams({
			origin: "sql-editor",
			connectionId,
			...params,
		});
		return send(app, "GET", `/api/executions?${search}`, undefined, cookie);
	}
	return { dataDir, id, alternate, foreign, owner, other, run, history };
}

it("requires a session and filters by user, connection, origin and retention", async () => {
	const { dataDir, id, alternate, foreign, owner, other, run, history } =
		await setup();
	await run(owner, id, "SELECT 0");
	await run(owner, id, "SELECT 1");
	await run(owner, id, "SELECT 2");
	await run(owner, alternate, "SELECT 3");
	await run(other, foreign, "SELECT 4");
	await run(other, foreign, "SELECT 5");

	const db = openDatabase(dataDir);
	try {
		const rows = db.$client
			.prepare(
				"SELECT id FROM execution WHERE connection_id = ? ORDER BY rowid",
			)
			.all(id) as { id: string }[];
		const [expired, explorer] = rows;
		db.$client
			.prepare("UPDATE execution SET created_at = 0 WHERE id = ?")
			.run(expired?.id);
		db.$client
			.prepare("UPDATE execution SET origin = 'explorer' WHERE id = ?")
			.run(explorer?.id);
		db.$client
			.prepare(
				"UPDATE execution SET connection_id = ? WHERE id = (SELECT id FROM execution WHERE connection_id = ? ORDER BY rowid LIMIT 1)",
			)
			.run(id, foreign);
	} finally {
		db.$client.close();
	}

	expect((await history("", id)).status).toBe(401);
	const response = await history(owner, id);
	expect(response.status).toBe(200);
	expect(response.headers.get("cache-control")).toBe("no-store");
	expect(await response.json()).toEqual({
		entries: [
			expect.objectContaining({
				statement: { state: "complete", text: "SELECT 2" },
			}),
		],
		nextCursor: null,
	});
	for (const [cookie, connectionId] of [
		[other, id],
		[owner, foreign],
		[owner, "missing"],
	] as const) {
		expect(await (await history(cookie, connectionId)).json()).toEqual({
			entries: [],
			nextCursor: null,
		});
	}
	const invalidQueries: Record<string, string>[] = [
		{ limit: "0" },
		{ limit: "101" },
		{ beforeId: "one" },
		{ origin: "explorer" },
	];
	for (const params of invalidQueries) {
		expect((await history(owner, id, params)).status).toBe(400);
	}
});

it("paginates tied timestamps and lists clipped or unreadable SQL without enabling reload", async () => {
	const { dataDir, id, owner, run, history } = await setup();
	await run(owner, id, "SELECT 1");
	const long = `SELECT 2 /*${"x".repeat(8192)}*/`;
	await run(owner, id, long);
	const db = openDatabase(dataDir);
	try {
		const rows = db.$client
			.prepare("SELECT id FROM execution ORDER BY rowid")
			.all() as { id: string }[];
		const [first, second] = rows;
		db.$client
			.prepare(
				"UPDATE execution SET id = 'a', statement = 'corrupt' WHERE id = ?",
			)
			.run(first?.id);
		db.$client
			.prepare("UPDATE execution SET id = 'b' WHERE id = ?")
			.run(second?.id);
		db.$client.prepare("UPDATE execution SET created_at = ?").run(Date.now());
	} finally {
		db.$client.close();
	}

	const first = (await (await history(owner, id, { limit: "1" })).json()) as {
		entries: unknown[];
		nextCursor: { id: string; createdAt: string };
	};
	expect(first.entries).toEqual([
		expect.objectContaining({
			id: "b",
			statement: { state: "truncated", text: long.slice(0, 8192) },
		}),
	]);
	expect(first.nextCursor).toEqual({ id: "b", createdAt: expect.any(String) });
	const next = await (
		await history(owner, id, {
			limit: "1",
			beforeId: first.nextCursor.id,
			beforeCreatedAt: first.nextCursor.createdAt,
		})
	).json();
	expect(next).toEqual({
		entries: [
			expect.objectContaining({ id: "a", statement: { state: "unreadable" } }),
		],
		nextCursor: null,
	});
});
