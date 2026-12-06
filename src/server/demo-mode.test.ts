import { randomBytes } from "node:crypto";
import { assert, describe, expect, it, vi } from "vitest";
import { createAuth } from "./auth/auth.ts";
import { createSecretBox } from "./crypto/secret-box.ts";
import { llmSettings, session, user } from "./db/schema.ts";
import type { ResultSet, Table } from "./target-databases/domain/port.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	newSecret,
	post,
	readExecutions,
	send,
	signIn,
	signUp,
	startApp,
	withTestDatabase,
} from "./testing/app.ts";
import { stubDriver } from "./testing/stub-driver.ts";

const origin = "https://demo.example.test";
const refusal = { error: "unavailable-in-demo" };
const orders = {
	name: "orders",
	kind: "base table",
	estimatedRows: 3,
	columns: [{ name: "id", type: "integer", nullable: false, default: null }],
	primaryKey: ["id"],
	indexes: [],
	foreignKeys: [],
} satisfies Table;
const seeded = {
	name: "Shop",
	engine: "postgres",
	host: "postgres",
	port: 5432,
	database: "shop",
	user: "dbvision_reader",
} as const;

function resultOf(rows: ResultSet["rows"]): ResultSet {
	return {
		columns: [{ name: "id", type: "integer", kind: "number" }],
		rows,
		truncated: false,
	};
}

/**
 * A demo as a deployment prepares it: the visitor account and the connection exist before
 * demo mode is on, because a demo creates neither.
 */
async function startDemo({ publicUrl }: { publicUrl?: string } = {}) {
	const dataDir = newDataDir();
	const shared = {
		dataDir,
		secret: newSecret(),
		secretBox: createSecretBox(randomBytes(32)),
	};
	const visitor = credentials("visitor");
	const preparation = startApp(shared);
	const prepared = cookieFrom(await signUp(preparation, visitor));
	const saved = await post(preparation, "/api/connections", seeded, prepared);
	assert(saved.status === 201);
	const { id } = (await saved.json()) as { id: string };

	const execute = vi.fn(async () => resultOf([[1]]));
	const readPage = vi.fn(async () => resultOf([[1]]));
	const driver = {
		...stubDriver(),
		execute,
		readPage,
		introspect: async () => ({
			schemas: [{ name: "public", tables: [orders] }],
		}),
	};
	const createDriver = vi.fn(() => driver);
	const app = startApp({ ...shared, publicUrl, demoMode: true, createDriver });
	const visit = async () =>
		cookieFrom(
			publicUrl
				? await app.request(`${publicUrl}/api/auth/sign-in/email`, {
						method: "POST",
						headers: { "content-type": "application/json", origin: publicUrl },
						body: JSON.stringify(visitor),
					})
				: await signIn(app, visitor),
		);
	return {
		app,
		dataDir,
		visitor,
		visit,
		createDriver,
		driver,
		execute,
		readPage,
		path: `/api/connections/${id}`,
	};
}

function getSession(app: App, cookie: string) {
	return app.request("/api/auth/get-session", { headers: { cookie } });
}

describe("a regular instance", () => {
	it("says it is not a demo", async () => {
		const app = startApp();

		const capabilities = await app.request("/api/capabilities");

		expect(await capabilities.json()).toEqual({ demoMode: false });
	});

	it("keeps sign-up open on an empty database", async () => {
		const app = startApp();

		const signUpStatus = await app.request("/api/sign-up");

		expect(await signUpStatus.json()).toEqual({ open: true });
	});

	it("still tests a connection", async () => {
		const app = startApp();
		const cookie = cookieFrom(await signUp(app, credentials("ada")));

		const probe = await post(app, "/api/connections/test", seeded, cookie);

		expect(probe.status).toBe(200);
	});

	it("still serves the AI settings", async () => {
		const app = startApp();
		const cookie = cookieFrom(await signUp(app, credentials("ada")));

		const settings = await send(
			app,
			"GET",
			"/api/llm-settings",
			undefined,
			cookie,
		);

		expect(settings.status).toBe(200);
	});

	it("keeps the normal SQL request body limit", async () => {
		const app = startApp({
			createDriver: () => ({
				...stubDriver(),
				execute: async () => resultOf([[1]]),
			}),
		});
		const cookie = cookieFrom(await signUp(app, credentials("ada")));
		const saved = await post(app, "/api/connections", seeded, cookie);
		const { id } = (await saved.json()) as { id: string };

		const response = await post(
			app,
			`/api/connections/${id}/query`,
			{ sql: `SELECT '${"x".repeat(32 * 1024)}'` },
			cookie,
		);

		expect(response.status).toBe(200);
	});

	it("serves MCP when it has a public origin", async () => {
		const app = startApp({ publicUrl: origin });

		expect((await post(app, "/mcp", {})).status).toBe(401);
		expect(
			(await app.request("/.well-known/oauth-authorization-server")).status,
		).toBe(200);
	});
});

describe("a demo", () => {
	it("says so before anyone signs in", async () => {
		const { app } = await startDemo();

		const capabilities = await app.request("/api/capabilities");

		expect(capabilities.status).toBe(200);
		expect(await capabilities.json()).toEqual({ demoMode: true });
	});

	it("signs the visitor in as the seeded account", async () => {
		const { app, visit } = await startDemo();

		const current = await getSession(app, await visit());

		expect(await current.json()).toMatchObject({
			user: { email: "visitor@example.com" },
		});
	});

	it("rejects an untrusted login callback without logging its URL", async () => {
		const { app, visitor } = await startDemo();
		using error = vi.spyOn(console, "error").mockImplementation(() => {});

		const response = await post(app, "/api/auth/sign-in/email", {
			...visitor,
			callbackURL: "https://untrusted.example.test/return",
		});

		expect(response.status).toBe(403);
		expect(error).not.toHaveBeenCalled();
	});

	it("lists the seeded connection", async () => {
		const { app, visit } = await startDemo();

		const listed = await send(
			app,
			"GET",
			"/api/connections",
			undefined,
			await visit(),
		);

		expect(await listed.json()).toMatchObject([seeded]);
	});

	it.each([
		["the connection", ""],
		["its structure", "/structure"],
		["a table", "/tables/public/orders"],
		["its diagram", "/diagram"],
		["its completions", "/completions"],
	])("lets the visitor read %s", async (_what, read) => {
		const { app, visit, path } = await startDemo();

		const response = await send(
			app,
			"GET",
			`${path}${read}`,
			undefined,
			await visit(),
		);

		expect(response.status).toBe(200);
	});

	it("tells the visitor which engines exist", async () => {
		const { app, visit } = await startDemo();

		const engines = await send(
			app,
			"GET",
			"/api/engines",
			undefined,
			await visit(),
		);

		expect(engines.status).toBe(200);
	});

	it("lets the visitor read a page of a table", async () => {
		const { app, visit, path } = await startDemo();

		const rows = await post(
			app,
			`${path}/rows`,
			{ schema: "public", table: "orders" },
			await visit(),
		);

		expect(await rows.json()).toMatchObject({ rows: [[1]] });
	});

	it("lets the visitor run a statement", async () => {
		const { app, visit, path } = await startDemo();

		const query = await post(
			app,
			`${path}/query`,
			{ sql: "SELECT 1" },
			await visit(),
		);

		expect(await query.json()).toMatchObject({ rows: [[1]] });
	});

	it("keeps no record of what the visitor runs", async () => {
		const { app, visit, path, dataDir } = await startDemo();

		await post(app, `${path}/query`, { sql: "SELECT 1" }, await visit());

		// Every visitor is the same account: nothing they run is kept.
		expect(readExecutions(dataDir)).toEqual([]);
	});

	it("still asks for a session", async () => {
		const { app, path } = await startDemo();

		expect((await send(app, "GET", "/api/connections")).status).toBe(401);
		expect((await post(app, `${path}/query`, { sql: "SELECT 1" })).status).toBe(
			401,
		);
	});

	it("caps the rows and the time of a statement, whatever the request asks for", async () => {
		const { app, visit, path, execute } = await startDemo();
		execute.mockResolvedValue(
			resultOf(Array.from({ length: 150 }, (_, index) => [index])),
		);

		const response = await post(
			app,
			`${path}/query`,
			{
				sql: "SELECT generate_series(1, 150)",
				maxRows: 10_000,
				timeoutMs: 300_000,
			},
			await visit(),
		);

		expect(execute).toHaveBeenCalledExactlyOnceWith(
			"SELECT generate_series(1, 150)",
			{ maxRows: 100, timeoutMs: 2000 },
		);
		const result = (await response.json()) as ResultSet;
		expect(result.rows).toHaveLength(100);
		expect(result.truncated).toBe(true);
	});

	it("caps the bytes of a result", async () => {
		const { app, visit, path, execute } = await startDemo();
		execute.mockResolvedValue(
			resultOf(Array.from({ length: 50 }, () => ["x".repeat(4096)])),
		);

		const response = await post(
			app,
			`${path}/query`,
			{ sql: "SELECT 1" },
			await visit(),
		);

		const result = (await response.json()) as ResultSet;
		expect(result.rows.length).toBeLessThan(50);
		expect(Buffer.byteLength(JSON.stringify(result.rows))).toBeLessThanOrEqual(
			64 * 1024,
		);
		expect(result.truncated).toBe(true);
	});

	it("caps a page of rows at 100 and gives PostgreSQL two seconds", async () => {
		const { app, visit, path, readPage } = await startDemo();

		await post(
			app,
			`${path}/rows`,
			{ schema: "public", table: "orders", limit: 500 },
			await visit(),
		);

		expect(readPage).toHaveBeenCalledExactlyOnceWith(
			{ schema: "public", name: "orders" },
			{ limit: 100, offset: 0, timeoutMs: 2000 },
			orders,
		);
	});

	it("answers 429 at once to a fifth statement while four are running", async () => {
		const { app, visit, path, execute } = await startDemo();
		const cookie = await visit();
		const running = Promise.withResolvers<ResultSet>();
		execute.mockReturnValue(running.promise);
		const run = () =>
			post(app, `${path}/query`, { sql: "SELECT pg_sleep(1)" }, cookie);
		const four = [run(), run(), run(), run()];
		await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(4));

		const fifth = await run();

		expect(fifth.status).toBe(429);
		expect(fifth.headers.get("Retry-After")).toBe("1");
		expect(execute).toHaveBeenCalledTimes(4);

		running.resolve(resultOf([[1]]));
		expect((await Promise.all(four)).map(({ status }) => status)).toEqual([
			200, 200, 200, 200,
		]);
		expect((await run()).status).toBe(200);
	});

	it("refuses a request body over 32 KiB before it reaches the database", async () => {
		const { app, visit, path, execute } = await startDemo();

		const response = await post(
			app,
			`${path}/query`,
			{ sql: `SELECT '${"x".repeat(32 * 1024)}'` },
			await visit(),
		);

		expect(response.status).toBe(413);
		expect(execute).not.toHaveBeenCalled();
	});

	it("refuses to change, test or refresh a connection, and reaches no other host", async () => {
		const { app, visit, path, createDriver, driver } = await startDemo();
		const cookie = await visit();
		const elsewhere = { ...seeded, name: "Elsewhere", host: "10.0.0.5" };

		for (const [method, target, body] of [
			["POST", "/api/connections", elsewhere],
			["POST", "/api/connections/test", elsewhere],
			["POST", `${path}/test`, { host: "10.0.0.5" }],
			["POST", `${path}/test`, {}],
			["PATCH", path, { host: "10.0.0.5" }],
			["DELETE", path, undefined],
			["POST", `${path}/structure/refresh`, undefined],
		] as const) {
			const response = await send(app, method, target, body, cookie);
			expect(response.status, `${method} ${target}`).toBe(403);
			expect(await response.json()).toEqual(refusal);
		}

		const listed = await send(
			app,
			"GET",
			"/api/connections",
			undefined,
			cookie,
		);
		expect(await listed.json()).toMatchObject([seeded]);
		expect(createDriver).not.toHaveBeenCalled();
		expect(driver.test).not.toHaveBeenCalled();
	});

	it("refuses AI settings, chat, SQL generation and chart suggestions", async () => {
		const { app, visit, path, dataDir, execute } = await startDemo();
		const cookie = await visit();
		const settings = {
			provider: "openai",
			model: "model",
			apiKey: "not-a-real-key",
		};

		for (const [method, target, body] of [
			["GET", "/api/llm-settings", undefined],
			["PUT", "/api/llm-settings", settings],
			["DELETE", "/api/llm-settings", undefined],
			["POST", "/api/llm-settings/test", undefined],
			["POST", `${path}/chat`, { message: "hello" }],
			["GET", `${path}/chat/conversations`, undefined],
			["GET", `${path}/chat/conversations/${crypto.randomUUID()}`, undefined],
			[
				"DELETE",
				`${path}/chat/conversations/${crypto.randomUUID()}`,
				undefined,
			],
			["POST", `${path}/sql/generate`, { request: "all orders" }],
			[
				"POST",
				`${path}/charts/suggest`,
				{ source: { type: "table", schema: "public", name: "orders" } },
			],
		] as const) {
			const response = await send(app, method, target, body, cookie);
			expect(response.status, `${method} ${target}`).toBe(403);
			expect(await response.json()).toEqual(refusal);
		}

		expect(
			withTestDatabase(dataDir, (db) => db.select().from(llmSettings).all()),
		).toEqual([]);
		expect(execute).not.toHaveBeenCalled();
	});

	it("refuses the SQL history and the MCP client routes", async () => {
		const { app, visit, path } = await startDemo();
		const cookie = await visit();
		const connectionId = path.split("/").at(-1);

		for (const [method, target, body] of [
			[
				"GET",
				`/api/executions?origin=sql-editor&connectionId=${connectionId}`,
				undefined,
			],
			["GET", "/api/mcp/clients", undefined],
			[
				"POST",
				"/api/mcp/access",
				{ oauthQuery: "client_id=x", connectionIds: [connectionId] },
			],
			["DELETE", "/api/mcp/clients/client", undefined],
		] as const) {
			const response = await send(app, method, target, body, cookie);
			expect(response.status, `${method} ${target}`).toBe(403);
			expect(await response.json()).toEqual(refusal);
		}
	});

	it("serves no MCP endpoint, discovery or OAuth, even with a public origin", async () => {
		const { app, visit } = await startDemo({ publicUrl: origin });
		const cookie = await visit();

		expect((await post(app, "/mcp", {}, cookie)).status).toBe(404);
		for (const discovery of [
			"/.well-known/oauth-protected-resource",
			"/.well-known/oauth-protected-resource/mcp",
			"/.well-known/oauth-authorization-server",
		])
			expect((await app.request(discovery)).status, discovery).toBe(404);
		for (const [method, target, body] of [
			[
				"POST",
				"/api/auth/oauth2/register",
				{
					redirect_uris: ["https://client.example.test/cb"],
					token_endpoint_auth_method: "none",
				},
			],
			[
				"GET",
				"/api/auth/oauth2/authorize?client_id=x&response_type=code",
				undefined,
			],
			["POST", "/api/auth/oauth2/token", { grant_type: "authorization_code" }],
			["POST", "/api/auth/oauth2/consent", { accept: true }],
			["GET", "/api/auth/jwks", undefined],
			["GET", "/api/auth/.well-known/oauth-authorization-server", undefined],
		] as const) {
			const response = await send(app, method, target, body, cookie);
			expect(response.status, `${method} ${target}`).toBe(403);
		}
	});

	it("keeps sign-up closed on an empty database", async () => {
		const dataDir = newDataDir();
		const app = startApp({ dataDir, demoMode: true });

		expect(await (await app.request("/api/sign-up")).json()).toEqual({
			open: false,
		});
		const response = await signUp(app, credentials("first"));

		expect(response.status).toBe(403);
		expect(
			withTestDatabase(dataDir, (db) => db.select().from(user).all()),
		).toEqual([]);
	});

	it("refuses every account change, so the published password keeps working", async () => {
		const { app, visit, visitor } = await startDemo();
		const cookie = await visit();
		const newPassword = randomBytes(12).toString("hex");

		for (const [method, target, body] of [
			["POST", "/api/auth/sign-up/email", credentials("second")],
			[
				"POST",
				"/api/auth/change-password",
				{ currentPassword: visitor.password, newPassword },
			],
			["POST", "/api/auth/change-email", { newEmail: "taken@example.com" }],
			["POST", "/api/auth/update-user", { name: "Taken" }],
			["POST", "/api/auth/delete-user", { password: visitor.password }],
			["POST", "/api/auth/request-password-reset", { email: visitor.email }],
			["POST", "/api/auth/reset-password", { newPassword, token: "token" }],
			["POST", "/api/auth/send-verification-email", { email: visitor.email }],
			["GET", "/api/auth/list-accounts", undefined],
			["POST", "/api/auth/unlink-account", { providerId: "credential" }],
		] as const) {
			const response = await send(app, method, target, body, cookie);
			expect(response.status, `${method} ${target}`).toBe(403);
			expect(await response.json()).toEqual(refusal);
		}

		expect((await signIn(app, visitor)).status).toBe(200);
		const current = await getSession(app, cookie);
		expect(await current.json()).toMatchObject({
			user: { name: "visitor", email: visitor.email },
		});
	});

	it("keeps two visitors' sessions apart", async () => {
		const { app, visit, dataDir } = await startDemo();
		const first = await visit();
		const second = await visit();
		const tokens = withTestDatabase(dataDir, (db) =>
			db.select({ token: session.token }).from(session).all(),
		);

		for (const [method, target, body] of [
			["GET", "/api/auth/list-sessions", undefined],
			["POST", "/api/auth/revoke-session", { token: tokens.at(-1)?.token }],
			["POST", "/api/auth/revoke-sessions", undefined],
			["POST", "/api/auth/revoke-other-sessions", undefined],
		] as const) {
			const response = await send(app, method, target, body, first);
			expect(response.status, `${method} ${target}`).toBe(403);
		}
		expect(await (await getSession(app, second)).json()).not.toBeNull();

		expect((await post(app, "/api/auth/sign-out", {}, first)).status).toBe(200);

		expect(await (await getSession(app, first)).json()).toBeNull();
		expect(await (await getSession(app, second)).json()).toMatchObject({
			user: { email: "visitor@example.com" },
		});
	});

	it("refuses inside Better Auth too, should a request get past the route allowlist", async () => {
		const dataDir = newDataDir();
		const visitor = credentials("visitor");
		await signUp(startApp({ dataDir }), visitor);
		const users = () =>
			withTestDatabase(dataDir, (db) =>
				db.select({ name: user.name }).from(user).all(),
			);
		const auth = withTestDatabase(dataDir, (db) => {
			const demo = createAuth(db, {
				secret: newSecret(),
				allowSignUp: true,
				demoMode: true,
				publicUrl: origin,
				hasMcpGrant: () => false,
			});
			return Promise.all(
				(
					[
						["/sign-up/email", credentials("second")],
						["/update-user", { name: "Taken" }],
						["/oauth2/register", { redirect_uris: [] }],
					] as const
				).map(([path, body]) =>
					demo.handler(
						new Request(`${origin}/api/auth${path}`, {
							method: "POST",
							headers: { "content-type": "application/json", origin },
							body: JSON.stringify(body),
						}),
					),
				),
			);
		});

		// The OAuth plugins are not mounted, so their endpoints do not exist.
		expect((await auth).map(({ status }) => status)).toEqual([403, 403, 404]);
		expect(users()).toEqual([{ name: "visitor" }]);
	});
});
