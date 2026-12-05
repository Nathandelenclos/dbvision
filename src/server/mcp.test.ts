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

it.each(["GET", "DELETE", "OPTIONS"])(
	"answers 405 for %s /mcp with no session stream or CORS",
	async (method) => {
		const { app } = fixture();
		const response = await app.request("/mcp", { method });
		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("POST");
		expect(response.headers.has("access-control-allow-origin")).toBe(false);
	},
);

it("leaves /mcp unmounted without a public URL", async () => {
	const app = startApp();
	expect((await request(app, "tools/list")).status).toBe(404);
	expect((await app.request("/mcp", { method: "GET" })).status).toBe(404);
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

// 2025-era Streamable HTTP clients (Claude Code, Codex): no session, one exchange per POST.
function legacyRequest(
	app: App,
	body: Record<string, unknown>,
	token?: string,
	headers: Record<string, string> = {},
) {
	return app.request("/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			...(token ? { authorization: `Bearer ${token}` } : {}),
			...headers,
		},
		body: JSON.stringify({ jsonrpc: "2.0", ...body }),
	});
}

async function legacyResult(response: Response) {
	expect(response.status).toBe(200);
	expect(response.headers.has("mcp-session-id")).toBe(false);
	const text = await response.text();
	const data = text.split("\n").find((line) => line.startsWith("data: "));
	return JSON.parse(data?.slice("data: ".length) ?? "null").result;
}

it("serves a 2025-era client statelessly without sessions", async () => {
	const { app, call, connection, token, user } = fixture();
	const owner = await user("owner");
	const connectionId = await connection(owner.cookie);
	const bearer = await token({ sub: owner.id });
	const era = { "mcp-protocol-version": "2025-06-18" };

	const init = await legacyRequest(
		app,
		{
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-06-18",
				capabilities: {},
				clientInfo: { name: "old-client", version: "1.0.0" },
			},
		},
		bearer,
	);
	expect(await legacyResult(init)).toMatchObject({
		protocolVersion: "2025-06-18",
		serverInfo: { name: "dbvision" },
	});

	const initialized = await legacyRequest(
		app,
		{ method: "notifications/initialized" },
		bearer,
		era,
	);
	expect(initialized.status).toBe(202);

	const list = await legacyRequest(
		app,
		{ id: 2, method: "tools/list" },
		bearer,
		era,
	);
	expect((await legacyResult(list)).tools).toHaveLength(5);

	const run = await legacyRequest(
		app,
		{
			id: 3,
			method: "tools/call",
			params: { name: "list_tables", arguments: { connectionId } },
		},
		bearer,
		era,
	);
	expect(await legacyResult(run)).toMatchObject({ isError: false });
	// The modern era still works on the same endpoint.
	expect(await call("list_tables", { connectionId }, bearer)).toMatchObject({
		isError: false,
	});
});

it("applies the same guards to a 2025-era request", async () => {
	const { app, call, connection, token, user } = fixture();
	const owner = await user("owner");
	const stranger = await user("stranger");
	const connectionId = await connection(owner.cookie);
	const era = { "mcp-protocol-version": "2025-06-18" };
	const list = { id: 1, method: "tools/list" };

	const anonymous = await legacyRequest(app, list, undefined, era);
	expect(anonymous.status).toBe(401);
	expect(anonymous.headers.get("www-authenticate")).toContain(metadataUrl);
	expect(
		(
			await legacyRequest(app, list, await token(), {
				...era,
				origin: "https://different.example",
			})
		).status,
	).toBe(403);
	expect(
		(
			await legacyRequest(
				app,
				{ id: 1, method: "tools/list", params: { pad: "x".repeat(2 ** 20) } },
				await token(),
				era,
			)
		).status,
	).toBe(413);
	// The user comes from the token, so another user's connection stays hidden.
	expect(
		await call(
			"list_tables",
			{ connectionId },
			await token({ sub: stranger.id }),
		),
	).toMatchObject({ isError: true, value: { code: "connection-not-found" } });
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
