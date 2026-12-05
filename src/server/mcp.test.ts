import { randomBytes } from "node:crypto";
import { expect, it, onTestFinished, vi } from "vitest";
import { createApp } from "./app.ts";
import { createAuth } from "./auth/auth.ts";
import { createSecretBox } from "./crypto/secret-box.ts";
import { openDatabase } from "./db/index.ts";
import { execution } from "./db/schema.ts";
import { DriverError } from "./target-databases/domain/port.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	newSecret,
	post,
	signUp,
	startApp,
} from "./testing/app.ts";
import { stubDriver } from "./testing/stub-driver.ts";

const publicUrl = "http://localhost";
const audience = `${publicUrl}/mcp`;
const metadataUrl = `${publicUrl}/.well-known/oauth-protected-resource/mcp`;
const revision = "2026-07-28";
const clientId = "test-mcp-client";
const schema = "public";
const name = "orders";
const kind = "base table" as const;
const columns = [{ name: "id", type: "integer", kind: "number" as const }];

function request(
	app: App,
	method: string,
	params: Record<string, unknown> = {},
	token?: string,
	headers: Record<string, string> = {},
) {
	return app.request("/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"mcp-protocol-version": revision,
			"mcp-method": method,
			...(method === "tools/call" ? { "mcp-name": String(params.name) } : {}),
			...(token ? { authorization: `Bearer ${token}` } : {}),
			...headers,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": revision,
					"io.modelcontextprotocol/clientInfo": {
						name: "test-client",
						version: "1.0.0",
					},
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
}

function fixture() {
	const db = openDatabase(newDataDir());
	const auth = createAuth(db, {
		publicUrl,
		secret: newSecret(),
		allowSignUp: true,
	});
	onTestFinished(async () => {
		await auth.$context;
		db.$client.close();
	});
	const driver = {
		...stubDriver(),
		introspect: vi.fn(async () => ({
			schemas: [
				{
					name: schema,
					tables: [
						{
							name,
							kind,
							estimatedRows: null,
							columns: [],
							primaryKey: [],
							indexes: [],
							foreignKeys: [],
						},
					],
				},
			],
		})),
		execute: vi.fn(async () => ({ columns, rows: [[42]], truncated: false })),
	};
	const app = createApp({
		auth,
		db,
		secretBox: createSecretBox(randomBytes(32)),
		isSignUpOpen: async () => true,
		createDriver: () => driver,
	});

	async function user(name: string) {
		const response = await signUp(app, credentials(name));
		expect(response.status).toBe(200);
		const { user } = (await response.json()) as { user: { id: string } };
		return { id: user.id, cookie: cookieFrom(response) };
	}

	async function token(payload: Record<string, unknown> = {}) {
		const signed = await auth.api.signJWT({
			body: {
				payload: { sub: "test-user", aud: audience, azp: clientId, ...payload },
			},
		});
		return signed.token;
	}

	async function connection(cookie: string) {
		const response = await post(
			app,
			"/api/connections",
			{
				name: "Shop",
				engine: "postgres",
				host: "shop.internal",
				port: 5432,
				database: "shop",
				user: "reader",
				aiDataMode: "schema",
			},
			cookie,
		);
		expect(response.status).toBe(201);
		return ((await response.json()) as { id: string }).id;
	}

	async function call(
		name: string,
		args: Record<string, unknown>,
		token: string,
	) {
		const response = await request(
			app,
			"tools/call",
			{ name, arguments: args },
			token,
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("application/json");
		expect(response.headers.has("mcp-session-id")).toBe(false);
		const { result } = (await response.json()) as {
			result: { isError?: boolean; content: [{ type: "text"; text: string }] };
		};
		return {
			isError: result.isError ?? false,
			value: JSON.parse(result.content[0].text),
		};
	}

	return { app, db, driver, token, user, connection, call };
}

it("advertises protected resource metadata to unauthenticated callers", async () => {
	const { app, user } = fixture();
	const { cookie } = await user("browser");
	const response = await request(app, "tools/list", {}, undefined, { cookie });
	expect(response.status).toBe(401);
	expect(response.headers.get("www-authenticate")).toContain(
		`resource_metadata="${metadataUrl}"`,
	);
});

it.each([
	{ aud: `${publicUrl}/elsewhere` },
	{ exp: 1 },
	{ iss: "https://different.example" },
	{ sub: "" },
	{ azp: 7 },
])("rejects a signed token with invalid claims %j", async (claims) => {
	const { app, token } = fixture();
	const response = await request(app, "tools/list", {}, await token(claims));
	expect(response.status).toBe(401);
	expect(response.headers.get("www-authenticate")).toContain(metadataUrl);
});

it.each(["GET", "DELETE"])("answers 404 for %s /mcp", async (method) => {
	const { app } = fixture();
	expect((await app.request("/mcp", { method })).status).toBe(404);
});

it("leaves POST /mcp unmounted without a public URL", async () => {
	expect((await request(startApp(), "tools/list")).status).toBe(404);
});

it.each([
	["origin", "https://different.example"],
	["host", "different.example"],
])("rejects a request with a mismatched %s header", async (name, value) => {
	const { app, token } = fixture();
	expect(
		(await request(app, "tools/list", {}, await token(), { [name]: value }))
			.status,
	).toBe(403);
});

it("rejects a 2025-era initialize request", async () => {
	const { app, token } = fixture();
	const response = await app.request("/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			authorization: `Bearer ${await token()}`,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-11-25",
				capabilities: {},
				clientInfo: { name: "test-client", version: "1.0.0" },
			},
		}),
	});
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({
		error: { data: { supported: [revision] } },
	});
});

it("advertises all catalog tools with their input schemas", async () => {
	const { app, token } = fixture();
	const response = await request(app, "tools/list", {}, await token());
	expect(response.status).toBe(200);
	expect(response.headers.has("mcp-session-id")).toBe(false);
	const { result } = await response.json();
	expect(result.tools).toHaveLength(5);
	expect(result.tools).toEqual(
		expect.arrayContaining(
			Object.entries({
				list_connections: [],
				list_tables: ["connectionId"],
				describe_table: ["connectionId", "schema", "table"],
				sample_rows: ["connectionId", "schema", "table"],
				run_query: ["connectionId", "sql"],
			}).map(([name, required]) =>
				expect.objectContaining({
					name,
					description: expect.any(String),
					inputSchema: expect.objectContaining({
						type: "object",
						...(required.length > 0 ? { required } : {}),
					}),
				}),
			),
		),
	);
});

it("lists an owner's tables and audits the verified client", async () => {
	const { db, token, user, connection, call } = fixture();
	const owner = await user("owner");
	const connectionId = await connection(owner.cookie);
	expect(
		await call("list_tables", { connectionId }, await token({ sub: owner.id })),
	).toEqual({
		isError: false,
		value: [{ schema, name, kind }],
	});
	expect(db.select().from(execution).all()).toMatchObject([
		{
			connectionId,
			userId: owner.id,
			origin: "mcp",
			mcpClientId: clientId,
			operation: "introspect",
			statement: null,
		},
	]);
});

it("returns a catalog error for invalid tool arguments", async () => {
	const { call, token } = fixture();
	expect(await call("list_tables", { connectionId: 7 }, await token())).toEqual(
		{
			isError: true,
			value: { code: "invalid-input", message: "Invalid tool input" },
		},
	);
});

it("reports another user's connection as missing", async () => {
	const { call, connection, driver, token, user } = fixture();
	const owner = await user("owner");
	const stranger = await user("stranger");
	const connectionId = await connection(owner.cookie);
	expect(
		await call(
			"list_tables",
			{ connectionId },
			await token({ sub: stranger.id }),
		),
	).toEqual({
		isError: true,
		value: { code: "connection-not-found", message: "Connection not found" },
	});
	expect(driver.introspect).not.toHaveBeenCalled();
});

it("shares query metadata and records no SQL text in schema mode", async () => {
	const { call, connection, db, token, user } = fixture();
	const owner = await user("owner");
	const connectionId = await connection(owner.cookie);
	expect(
		await call(
			"run_query",
			{ connectionId, sql: "SELECT id FROM orders" },
			await token({ sub: owner.id }),
		),
	).toEqual({
		isError: false,
		value: { columns, rowCount: 1, truncated: false },
	});
	expect(db.select().from(execution).all()).toMatchObject([
		{
			origin: "mcp",
			mcpClientId: clientId,
			operation: "execute",
			statement: null,
		},
	]);
});

it.each([
	[
		new DriverError("permission", "private engine details"),
		"permission",
		"The database denied permission.",
	],
	[
		new Error("private engine details"),
		"internal-error",
		"Tool execution failed",
	],
])("returns a safe %j as %s", async (failure, code, message) => {
	const { call, connection, driver, token, user } = fixture();
	const owner = await user("owner");
	const connectionId = await connection(owner.cookie);
	driver.introspect.mockRejectedValueOnce(failure);
	expect(
		await call("list_tables", { connectionId }, await token({ sub: owner.id })),
	).toEqual({
		isError: true,
		value: { code, message },
	});
});

it("rejects a body over 1 MiB without relying on Content-Length", async () => {
	const { app, token } = fixture();
	const response = await request(
		app,
		"tools/call",
		{
			name: "run_query",
			arguments: { connectionId: "db", sql: " ".repeat(1024 * 1024) },
		},
		await token(),
	);
	expect(response.status).toBe(413);
});

it("blocks subscriptions on the POST endpoint", async () => {
	const { app, token } = fixture();
	const response = await request(
		app,
		"subscriptions/listen",
		{
			notifications: { toolsListChanged: true },
		},
		await token(),
	);
	expect(response.headers.get("content-type")).toContain("application/json");
	expect(await response.json()).toMatchObject({
		error: { code: -32_603, message: "Subscription limit reached" },
	});
});
