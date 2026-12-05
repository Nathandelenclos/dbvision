import { randomBytes, randomUUID } from "node:crypto";
import { expect, it, onTestFinished, vi } from "vitest";
import { createApp } from "./app.ts";
import { createAuth, protectMcp } from "./auth/auth.ts";
import { createSecretBox } from "./crypto/secret-box.ts";
import { openDatabase } from "./db/index.ts";
import {
	execution,
	mcpGrant,
	mcpGrantConnection,
	oauthClient,
} from "./db/schema.ts";
import { createDrizzleGrants } from "./mcp/infrastructure/drizzle-grants.ts";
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
		hasMcpGrant: createDrizzleGrants(db).hasGrant,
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

	let defaultUser: Promise<{ id: string }> | undefined;
	async function token(
		payload: Record<string, unknown> = {},
		connectionIds: string[] | null = [],
	) {
		let sub: string;
		if (typeof payload.sub === "string") {
			sub = payload.sub;
		} else {
			defaultUser ??= user("default-token-user");
			sub = (await defaultUser).id;
		}
		if (sub && connectionIds) {
			db.insert(oauthClient)
				.values({ id: randomUUID(), clientId, redirectUris: [] })
				.onConflictDoNothing()
				.run();
			db.insert(mcpGrant)
				.values({ userId: sub, clientId, createdAt: new Date() })
				.onConflictDoNothing()
				.run();
			for (const connectionId of connectionIds) {
				db.insert(mcpGrantConnection)
					.values({ userId: sub, clientId, connectionId })
					.onConflictDoNothing()
					.run();
			}
		}
		const signed = await auth.api.signJWT({
			body: {
				payload: { sub, aud: audience, azp: clientId, ...payload },
			},
		});
		return signed.token;
	}

	async function connection(cookie: string, name = "Shop") {
		const response = await post(
			app,
			"/api/connections",
			{
				name,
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

	return { app, auth, db, driver, token, user, connection, call };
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
	const bearer = await token({ sub: owner.id }, [connectionId]);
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
		await call(
			"list_tables",
			{ connectionId },
			await token({ sub: owner.id }, [connectionId]),
		),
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
			await token({ sub: owner.id }, [connectionId]),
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
		await call(
			"list_tables",
			{ connectionId },
			await token({ sub: owner.id }, [connectionId]),
		),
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

it("resolves the verified subject and client before handing off the granted connection IDs", async () => {
	const { auth, token, user } = fixture();
	const owner = await user("owner");
	const bearer = await token({ sub: owner.id }, null);
	const resolveGrant =
		vi.fn<
			(userId: string, clientId: string) => readonly string[] | undefined
		>();
	const handle = vi.fn(() => new Response(null, { status: 204 }));
	const protect = protectMcp(auth, new URL(audience), resolveGrant, handle);
	const req = new Request(audience, {
		headers: { authorization: `Bearer ${bearer}` },
	});
	expect((await protect(req)).status).toBe(401);
	expect(resolveGrant).toHaveBeenCalledWith(owner.id, clientId);
	expect(handle).not.toHaveBeenCalled();
	resolveGrant.mockReturnValue([]);
	expect((await protect(req)).status).toBe(204);
	expect(handle).toHaveBeenCalledWith(req, {
		authInfo: expect.objectContaining({
			extra: { userId: owner.id, connectionIds: [] },
		}),
	});
});

it("requires a current grant on every call and stops accepting a JWT after revoke", async () => {
	const { app, token, user } = fixture();
	const owner = await user("owner");
	const bearer = await token({ sub: owner.id }, null);
	const list = () => request(app, "tools/list", {}, bearer);
	const missing = await list();
	expect(missing.status).toBe(401);
	expect(missing.headers.get("www-authenticate")).toContain(
		'error="invalid_token"',
	);
	await token({ sub: owner.id });
	expect((await list()).status).toBe(200);
	expect(
		(
			await app.request(`/api/mcp/clients/${clientId}`, {
				method: "DELETE",
				headers: { cookie: owner.cookie },
			})
		).status,
	).toBe(204);
	expect((await list()).status).toBe(401);
});

it("lists granted connections and gives hidden and unknown IDs the same error", async () => {
	const { token, user, connection, call, driver } = fixture();
	const owner = await user("owner");
	const allowed = await connection(owner.cookie);
	const hidden = await connection(owner.cookie, "Hidden");
	const bearer = await token({ sub: owner.id }, [allowed]);
	expect(await call("list_connections", {}, bearer)).toEqual({
		isError: false,
		value: [{ id: allowed, name: "Shop", engine: "postgres" }],
	});
	for (const name of ["run_query", "describe_table"]) {
		const args =
			name === "run_query"
				? { sql: "SELECT id FROM orders" }
				: { schema, table: "orders" };
		const denied = await call(name, { connectionId: hidden, ...args }, bearer);
		expect(denied).toEqual({
			isError: true,
			value: { code: "connection-not-found", message: "Connection not found" },
		});
		expect(
			await call(name, { connectionId: randomUUID(), ...args }, bearer),
		).toEqual(denied);
	}
	expect(driver.execute).not.toHaveBeenCalled();
	expect(driver.introspect).not.toHaveBeenCalled();
});

it("records last use at most once per minute for the grant", async () => {
	const { app, db, token } = fixture();
	const bearer = await token();
	const start = Date.now();
	const list = () => request(app, "tools/list", {}, bearer);
	const lastUse = () => db.select().from(mcpGrant).get()?.lastUsedAt?.getTime();
	try {
		vi.setSystemTime(start);
		expect((await list()).status).toBe(200);
		expect(lastUse()).toBe(start);
		vi.setSystemTime(start + 60_000);
		expect((await list()).status).toBe(200);
		expect(lastUse()).toBe(start);
		vi.setSystemTime(start + 60_001);
		expect((await list()).status).toBe(200);
		expect(lastUse()).toBe(start + 60_001);
	} finally {
		vi.useRealTimers();
	}
});

it("serves the call when its last use cannot be recorded", async () => {
	const { app, db, token } = fixture();
	const bearer = await token();
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	db.$client.exec(`
		CREATE TRIGGER fail_last_use BEFORE UPDATE ON mcp_grant
		BEGIN SELECT RAISE(ABORT, 'test write failure'); END
	`);
	expect((await request(app, "tools/list", {}, bearer)).status).toBe(200);
	expect(error).toHaveBeenCalledWith("MCP last use not recorded", {
		errorClass: "SqliteError",
	});
	db.$client.exec("DROP TRIGGER fail_last_use");
	db.delete(mcpGrant).run();
	expect((await request(app, "tools/list", {}, bearer)).status).toBe(401);
});
