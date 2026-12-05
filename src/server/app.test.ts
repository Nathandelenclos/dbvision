import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, expect, it, onTestFinished, vi } from "vitest";
import { createSecretBox } from "./crypto/secret-box.ts";
import { openDatabase } from "./db/index.ts";
import { execution } from "./db/schema.ts";
import { withSpa } from "./http/spa.ts";
import { DriverError } from "./target-databases/domain/port.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	newSecret,
	post,
	send,
	signIn,
	signUp,
	startApp,
} from "./testing/app.ts";
import { stubDriver } from "./testing/stub-driver.ts";

function getSession(app: App, cookie: string) {
	return app.request("/api/auth/get-session", { headers: { cookie } });
}

async function auditableConnection() {
	const dataDir = newDataDir();
	const secretBox = createSecretBox(randomBytes(32));
	const result = { columns: [], rows: [[42]], truncated: true };
	const execute = vi.fn(async () => result);
	const app = startApp({
		dataDir,
		secretBox,
		createDriver: () => ({
			...stubDriver(),
			execute,
			readPage: async () => result,
			introspect: async () => ({
				schemas: [
					{
						name: "public",
						tables: [
							{
								name: "items",
								kind: "base table",
								estimatedRows: null,
								columns: [
									{
										name: "id",
										type: "integer",
										nullable: false,
										default: null,
									},
								],
								primaryKey: [],
								indexes: [],
								foreignKeys: [],
							},
						],
					},
				],
			}),
		}),
	});
	const signed = await signUp(app, credentials("ada"));
	const { user } = (await signed.json()) as { user: { id: string } };
	const cookie = cookieFrom(signed);
	const saved = await post(
		app,
		"/api/connections",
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
	assert(saved.status === 201);
	const { id } = (await saved.json()) as { id: string };
	const db = openDatabase(dataDir);
	onTestFinished(() => {
		db.$client.close();
	});
	return {
		app,
		cookie,
		db,
		execute,
		id,
		path: `/api/connections/${id}`,
		secretBox,
		userId: user.id,
	};
}

describe("target execution audit", () => {
	it("attributes editor and grid calls to the session and excludes cached catalog reads", async () => {
		const { app, cookie, db, id, path, secretBox, userId } =
			await auditableConnection();
		const sql = "SELECT 'editor text'";
		expect(
			(
				await post(
					app,
					`${path}/query`,
					{ sql, userId: "forged", origin: "mcp", clientId: "forged" },
					cookie,
				)
			).status,
		).toBe(200);
		expect(
			(
				await post(
					app,
					`${path}/rows`,
					{
						schema: "public",
						table: "items",
						limit: 1,
						offset: 0,
						orderBy: [{ column: "id", direction: "desc" }],
						filters: [{ column: "id", operator: "eq", value: "grid value" }],
					},
					cookie,
				)
			).status,
		).toBe(200);
		expect(
			(await send(app, "GET", `${path}/completions`, undefined, cookie)).status,
		).toBe(200);

		const records = db.select().from(execution).all();
		expect(records.map(({ operation }) => operation)).toEqual([
			"execute",
			"introspect",
			"readPage",
		]);
		for (const record of records)
			expect(record).toMatchObject({
				userId,
				connectionId: id,
				mcpClientId: null,
				status: "ok",
			});
		const [editor, catalog, page] = records;
		assert(editor?.statement);
		expect(secretBox.open(editor.statement)).toBe(sql);
		expect(editor).toMatchObject({
			origin: "sql-editor",
			rowCount: 1,
			truncated: true,
		});
		expect(catalog).toMatchObject({
			origin: "explorer",
			statement: null,
			rowCount: null,
			truncated: null,
		});
		expect(page).toMatchObject({
			origin: "explorer",
			statement: null,
			rowCount: 1,
			truncated: true,
			pageDetails: {
				schema: "public",
				table: "items",
				orderBy: [{ column: "id", direction: "desc" }],
				filters: [{ column: "id", operator: "eq" }],
			},
		});
		expect(JSON.stringify(records)).not.toMatch(/editor text|grid value/);
	});

	it("returns a generic server error when the audit insert and the target call both fail", async () => {
		const { app, cookie, db, execute, path } = await auditableConnection();
		using log = vi.spyOn(console, "error").mockImplementation(() => {});
		db.$client.exec(
			`CREATE TRIGGER deny_audit BEFORE INSERT ON execution BEGIN SELECT RAISE(ABORT, 'write refused'); END`,
		);
		execute.mockRejectedValueOnce(
			new DriverError("syntax", "engine diagnostic"),
		);
		const response = await post(
			app,
			`${path}/query`,
			{ sql: "SELECT 1" },
			cookie,
		);

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "Internal Server Error" });
		expect(execute).toHaveBeenCalledOnce();
		expect(JSON.stringify(log.mock.calls)).not.toMatch(
			/write refused|engine diagnostic|SELECT 1/,
		);
	});
});

describe("GET /api/health", () => {
	it("reports that the server is up", async () => {
		const response = await startApp().request("/api/health");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok" });
	});
});

describe("framing protection", () => {
	it("denies framing on API, OAuth metadata, SPA, asset and not-found responses", async () => {
		const clientDir = newDataDir();
		mkdirSync(join(clientDir, "assets"));
		writeFileSync(join(clientDir, "index.html"), "<title>DBVision</title>");
		writeFileSync(join(clientDir, "assets", "index.js"), "console.log(1)");
		const app = withSpa(startApp({ publicUrl: "http://localhost" }), clientDir);

		for (const [path, status] of [
			["/api/health", 200],
			["/.well-known/oauth-authorization-server", 200],
			["/.well-known/oauth-protected-resource/mcp", 200],
			["/mcp", 405],
			["/sign-in", 200],
			["/assets/index.js", 200],
			["/assets/missing.js", 404],
		] as const) {
			const response = await app.request(path);

			expect(response.status, path).toBe(status);
			expect(response.headers.get("X-Frame-Options"), path).toBe("DENY");
			expect(response.headers.get("Content-Security-Policy"), path).toBe(
				"frame-ancestors 'none'",
			);
		}
	});

	it("adds a framing policy while preserving a route's existing CSP", async () => {
		const app = startApp();
		app.get("/with-csp", (c) => {
			c.header("Content-Security-Policy", "default-src 'self'");
			return c.text("OK");
		});

		const response = await app.request("/with-csp");

		expect(response.headers.get("Content-Security-Policy")).toBe(
			"default-src 'self', frame-ancestors 'none'",
		);
	});
});

describe("sign-up", () => {
	it("lets the first user create an account", async () => {
		const app = startApp();
		const ada = credentials("ada");

		const response = await signUp(app, ada);

		expect(response.status).toBe(200);
		const session = await getSession(app, cookieFrom(response));
		expect((await session.json()).user.email).toBe(ada.email);
	});

	it("refuses a second account once the instance has a user", async () => {
		const app = startApp();
		await signUp(app, credentials("ada"));
		const grace = credentials("grace");

		const response = await signUp(app, grace);

		expect(response.status).toBe(403);
		expect(response.headers.getSetCookie()).toEqual([]);
		expect((await signIn(app, grace)).status).toBe(401);
	});

	it("accepts more accounts when sign-up is explicitly allowed", async () => {
		const app = startApp({ allowSignUp: true });
		await signUp(app, credentials("ada"));

		const response = await signUp(app, credentials("grace"));

		expect(response.status).toBe(200);
	});
});

describe("sign-in and sign-out", () => {
	it("opens a session for valid credentials", async () => {
		const app = startApp();
		const ada = credentials("ada");
		await signUp(app, ada);

		const response = await signIn(app, ada);

		expect(response.status).toBe(200);
		const session = await getSession(app, cookieFrom(response));
		expect((await session.json()).user.email).toBe(ada.email);
	});

	it("rejects a wrong password", async () => {
		const app = startApp();
		const ada = credentials("ada");
		await signUp(app, ada);

		const response = await signIn(app, {
			...ada,
			password: "not-the-password",
		});

		expect(response.status).toBe(401);
		expect(response.headers.getSetCookie()).toEqual([]);
	});

	it("ends the session on sign-out", async () => {
		const app = startApp();
		const ada = credentials("ada");
		const cookie = cookieFrom(await signUp(app, ada));

		const response = await post(app, "/api/auth/sign-out", {}, cookie);

		expect(response.status).toBe(200);
		expect(await (await getSession(app, cookie)).json()).toBeNull();
	});
});

describe("protected API routes", () => {
	it("answer 401 without a session", async () => {
		const response = await startApp().request("/api/connections");

		expect(response.status).toBe(401);
	});

	it("let a signed-in user through", async () => {
		const app = startApp();
		const cookie = cookieFrom(await signUp(app, credentials("ada")));

		const response = await app.request("/api/connections", {
			headers: { cookie },
		});

		expect(response.status).toBe(200);
	});
});

describe("secret revocation", () => {
	it("signs everyone out when the secret changes", async () => {
		const dataDir = newDataDir();
		const before = startApp({ dataDir });
		const cookie = cookieFrom(await signUp(before, credentials("ada")));

		const after = startApp({ dataDir, secret: newSecret() });

		expect(await (await getSession(after, cookie)).json()).toBeNull();
	});
});

describe("GET /api/sign-up", () => {
	it("tells visitors sign-up is open while the instance has no user", async () => {
		const response = await startApp().request("/api/sign-up");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ open: true });
	});

	it("tells visitors sign-up is closed once the first user exists", async () => {
		const app = startApp();
		await signUp(app, credentials("ada"));

		const response = await app.request("/api/sign-up");

		expect(await response.json()).toEqual({ open: false });
	});

	it("tells visitors sign-up stays open when the instance allows it", async () => {
		const app = startApp({ allowSignUp: true });
		await signUp(app, credentials("ada"));

		const response = await app.request("/api/sign-up");

		expect(await response.json()).toEqual({ open: true });
	});
});
