import { randomBytes } from "node:crypto";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createSecretBox, type SealedSecret } from "../../crypto/secret-box.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";

const api = "/api/connections";

const shop = {
	name: "Shop",
	engine: "postgres",
	host: "db.internal",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "require",
} as const;

const notes = { name: "Notes", engine: "sqlite", file: "notes.db" } as const;

function newPassword() {
	return randomBytes(12).toString("hex");
}

/** The API with PostgreSQL and SQLite drivers, open to several users, and a view of what it stores. */
function start(seal?: ReturnType<typeof createSecretBox>["seal"]) {
	const dataDir = newDataDir();
	const secretBox = createSecretBox(randomBytes(32));
	const app = startApp({
		dataDir,
		secretBox: seal ? { ...secretBox, seal } : secretBox,
		allowSignUp: true,
		supportedEngines: () => ["postgres", "sqlite"],
	});
	return {
		app,
		/** The password column as stored on disk. */
		storedPassword(id: string) {
			const file = new Database(join(dataDir, "dbvision.db"), {
				readonly: true,
			});
			try {
				return file
					.prepare("SELECT password FROM connection WHERE id = ?")
					.pluck()
					.get(id) as SealedSecret | null;
			} finally {
				file.close();
			}
		},
		open: secretBox.open,
	};
}

async function signedIn(app: App, name = "ada") {
	return cookieFrom(await signUp(app, credentials(name)));
}

async function create(app: App, cookie: string, body: unknown = shop) {
	const response = await send(app, "POST", api, body, cookie);
	expect(response.status).toBe(201);
	return (await response.json()) as { id: string };
}

async function get(app: App, cookie: string, id: string) {
	return (await send(app, "GET", `${api}/${id}`, undefined, cookie)).json();
}

describe("connections API", () => {
	it.each([
		["GET", api, undefined],
		["POST", api, shop],
		["GET", `${api}/some-id`, undefined],
		["PATCH", `${api}/some-id`, shop],
		["DELETE", `${api}/some-id`, undefined],
	])("answers 401 to %s %s without a session", async (method, path, body) => {
		const { app } = start();

		const response = await send(app, method, path, body);

		expect(response.status).toBe(401);
	});

	describe("creating", () => {
		it("saves a server connection and says it has a password", async () => {
			const { app } = start();
			const cookie = await signedIn(app);

			const response = await send(
				app,
				"POST",
				api,
				{ ...shop, password: newPassword() },
				cookie,
			);

			expect(response.status).toBe(201);
			expect(await response.json()).toEqual({
				...shop,
				id: expect.any(String),
				aiDataMode: "schema",
				file: null,
				hasPassword: true,
				createdAt: expect.any(String),
				updatedAt: expect.any(String),
			});
		});

		it.each([shop, notes])(
			"saves and updates the AI data mode for $engine",
			async (target) => {
				const { app } = start();
				const cookie = await signedIn(app);
				const created = await create(app, cookie, {
					...target,
					aiDataMode: "samples",
				});
				expect(created).toMatchObject({ aiDataMode: "samples" });

				const path = `${api}/${created.id}`;
				const updated = await send(
					app,
					"PATCH",
					path,
					{ aiDataMode: "results" },
					cookie,
				);
				expect(updated.status).toBe(200);
				expect(await updated.json()).toMatchObject({ aiDataMode: "results" });
				const renamed = await send(
					app,
					"PATCH",
					path,
					{ name: "Renamed" },
					cookie,
				);
				expect(renamed.status).toBe(200);
				expect(await get(app, cookie, created.id)).toMatchObject({
					aiDataMode: "results",
				});
				const list = await send(app, "GET", api, undefined, cookie);
				expect(await list.json()).toMatchObject([
					{ id: created.id, aiDataMode: "results" },
				]);
			},
		);

		it("rejects unknown AI data modes when creating or updating a connection", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const invalid = { aiDataMode: "everything" };
			expect(
				(await send(app, "POST", api, { ...shop, ...invalid }, cookie)).status,
			).toBe(400);
			const { id } = await create(app, cookie);
			expect(
				(await send(app, "PATCH", `${api}/${id}`, invalid, cookie)).status,
			).toBe(400);
			expect(await get(app, cookie, id)).toMatchObject({
				aiDataMode: "schema",
			});
		});

		it("saves a connection without a password", async () => {
			const { app, storedPassword } = start();
			const cookie = await signedIn(app);

			const created = await create(app, cookie);

			expect(created).toMatchObject({ hasPassword: false });
			expect(storedPassword(created.id)).toBeNull();
		});

		it("connects without SSL unless a mode is given", async () => {
			const { app } = start();
			const { ssl: _, ...withoutSsl } = shop;

			const created = await create(app, await signedIn(app), withoutSsl);

			expect(created).toMatchObject({ ssl: "disable" });
		});

		it("saves a SQLite connection with only its file", async () => {
			const { app, storedPassword } = start();
			const cookie = await signedIn(app);

			const created = await create(app, cookie, {
				...notes,
				host: "ignored.internal",
				password: newPassword(),
			});

			expect(created).toMatchObject({
				...notes,
				host: null,
				port: null,
				database: null,
				user: null,
				ssl: null,
				hasPassword: false,
			});
			expect(storedPassword(created.id)).toBeNull();
		});

		it.each(["host", "port", "database", "user"] as const)(
			"refuses a server connection without %s",
			async (field) => {
				const { app } = start();
				const cookie = await signedIn(app);

				const response = await send(
					app,
					"POST",
					api,
					{ ...shop, [field]: undefined },
					cookie,
				);

				expect(response.status).toBe(400);
				expect((await response.json()).issues).toEqual([
					{ path: [field], message: expect.any(String) },
				]);
			},
		);

		it("refuses a SQLite connection without a file", async () => {
			const { app } = start();
			const cookie = await signedIn(app);

			const response = await send(
				app,
				"POST",
				api,
				{ name: "Notes", engine: "sqlite" },
				cookie,
			);

			expect(response.status).toBe(400);
			expect((await response.json()).issues).toEqual([
				{ path: ["file"], message: expect.any(String) },
			]);
		});

		it("refuses a NUL in a SQLite file name", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const response = await send(
				app,
				"POST",
				api,
				{ ...notes, file: "notes\0.db" },
				cookie,
			);

			expect(response.status).toBe(400);
		});

		it("refuses an engine that has no driver", async () => {
			const { app } = start();
			const cookie = await signedIn(app);

			const response = await send(
				app,
				"POST",
				api,
				{ ...shop, engine: "mysql" },
				cookie,
			);

			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({
				error: "No database driver is available for mysql.",
			});
			expect(
				await (await send(app, "GET", api, undefined, cookie)).json(),
			).toEqual([]);
		});

		it("refuses SQLite when the production registry has no adapter", async () => {
			const app = startApp();
			const cookie = await signedIn(app);

			const response = await send(app, "POST", api, notes, cookie);

			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({
				error: "No database driver is available for sqlite.",
			});
		});

		it.each([
			["host", "https://db.internal/path"],
			["port", 0],
			["port", 65536],
			["name", "x".repeat(101)],
		])("rejects an invalid %s at the boundary", async (field, value) => {
			const { app } = start();
			const cookie = await signedIn(app);

			const response = await send(
				app,
				"POST",
				api,
				{ ...shop, [field]: value },
				cookie,
			);

			expect(response.status).toBe(400);
			expect((await response.json()).issues).toEqual([
				{ path: [field], message: expect.any(String) },
			]);
		});

		it("refuses an engine it does not know", async () => {
			const { app } = start();

			const response = await send(
				app,
				"POST",
				api,
				{ ...shop, engine: "oracle" },
				await signedIn(app),
			);

			expect(response.status).toBe(400);
		});

		it("refuses a body that is not JSON", async () => {
			const { app } = start();

			const response = await app.request(api, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					cookie: await signedIn(app),
				},
				body: "{",
			});

			expect(response.status).toBe(400);
		});

		it("does not repeat a submitted password in a validation error", async () => {
			const { app } = start();
			const password = newPassword();

			const response = await send(
				app,
				"POST",
				api,
				{ ...shop, port: "not a port", password },
				await signedIn(app),
			);

			expect(response.status).toBe(400);
			expect(await response.text()).not.toContain(password);
		});

		it("refuses a second connection with the same name", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			await create(app, cookie);

			const response = await send(app, "POST", api, shop, cookie);

			expect(response.status).toBe(409);
			expect(await response.json()).toEqual({
				error: 'A connection named "Shop" already exists.',
			});
		});

		it("lets two users give their connections the same name", async () => {
			const { app } = start();
			await create(app, await signedIn(app, "ada"));

			const response = await send(
				app,
				"POST",
				api,
				shop,
				await signedIn(app, "grace"),
			);

			expect(response.status).toBe(201);
		});
	});

	describe("reading", () => {
		it("lists the user's connections sorted by name", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			await create(app, cookie);
			await create(app, cookie, notes);

			const response = await send(app, "GET", api, undefined, cookie);

			expect(response.status).toBe(200);
			expect(
				(await response.json()).map((c: { name: string }) => c.name),
			).toEqual(["Notes", "Shop"]);
		});

		it("returns one connection by id", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const created = await create(app, cookie);

			const response = await send(
				app,
				"GET",
				`${api}/${created.id}`,
				undefined,
				cookie,
			);

			expect(response.status).toBe(200);
			expect(await response.json()).toEqual(created);
		});

		it("answers 404 for a connection that does not exist", async () => {
			const { app } = start();

			const response = await send(
				app,
				"GET",
				`${api}/missing`,
				undefined,
				await signedIn(app),
			);

			expect(response.status).toBe(404);
		});
	});

	describe("updating", () => {
		it("changes the fields sent and keeps the others", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const created = await create(app, cookie);

			const response = await send(
				app,
				"PATCH",
				`${api}/${created.id}`,
				{
					name: "Shop replica",
					host: "replica.internal",
					password: newPassword(),
				},
				cookie,
			);

			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({
				...created,
				hasPassword: true,
				name: "Shop replica",
				host: "replica.internal",
				updatedAt: expect.any(String),
			});
		});

		it("keeps the stored password when none is sent", async () => {
			const { app, storedPassword, open } = start();
			const cookie = await signedIn(app);
			const password = newPassword();
			const { id } = await create(app, cookie, { ...shop, password });

			const response = await send(
				app,
				"PATCH",
				`${api}/${id}`,
				{ database: "archive" },
				cookie,
			);

			expect(await response.json()).toMatchObject({ hasPassword: true });
			expect(open(storedPassword(id) as SealedSecret)).toBe(password);
		});

		it("removes the stored password when null is sent", async () => {
			const { app, storedPassword } = start();
			const cookie = await signedIn(app);
			const { id } = await create(app, cookie, {
				...shop,
				password: newPassword(),
			});

			const response = await send(
				app,
				"PATCH",
				`${api}/${id}`,
				{ password: null },
				cookie,
			);

			expect(await response.json()).toMatchObject({ hasPassword: false });
			expect(storedPassword(id)).toBeNull();
		});

		it("replaces the stored password when a new one is sent", async () => {
			const { app, storedPassword, open } = start();
			const cookie = await signedIn(app);
			const { id } = await create(app, cookie, {
				...shop,
				password: newPassword(),
			});
			const replacement = newPassword();

			await send(
				app,
				"PATCH",
				`${api}/${id}`,
				{ password: replacement },
				cookie,
			);

			expect(open(storedPassword(id) as SealedSecret)).toBe(replacement);
		});

		it("moves a connection to SQLite and forgets its server fields and password", async () => {
			const { app, storedPassword } = start();
			const cookie = await signedIn(app);
			const { id } = await create(app, cookie, {
				...shop,
				password: newPassword(),
			});

			const response = await send(
				app,
				"PATCH",
				`${api}/${id}`,
				{ engine: "sqlite", file: "shop.db", password: null },
				cookie,
			);

			expect(await response.json()).toMatchObject({
				engine: "sqlite",
				file: "shop.db",
				host: null,
				port: null,
				database: null,
				user: null,
				ssl: null,
				hasPassword: false,
			});
			expect(storedPassword(id)).toBeNull();
		});

		it("refuses a change that leaves the connection incomplete for its engine", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const created = await create(app, cookie, notes);

			const response = await send(
				app,
				"PATCH",
				`${api}/${created.id}`,
				{ engine: "postgres", host: "db.internal" },
				cookie,
			);

			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({
				error: "A postgres connection requires host, port, database and user.",
			});
			expect(await get(app, cookie, created.id)).toEqual(created);
		});

		it("refuses to move a connection to an engine that has no driver", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const created = await create(app, cookie);

			const response = await send(
				app,
				"PATCH",
				`${api}/${created.id}`,
				{ engine: "mssql" },
				cookie,
			);

			expect(response.status).toBe(400);
			expect(await get(app, cookie, created.id)).toEqual(created);
		});

		it("refuses to rename a connection to a name the user already uses", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			await create(app, cookie);
			const { id } = await create(app, cookie, notes);

			const response = await send(
				app,
				"PATCH",
				`${api}/${id}`,
				{ name: "Shop" },
				cookie,
			);

			expect(response.status).toBe(409);
		});

		it("answers 404 for a connection that does not exist", async () => {
			const { app } = start();

			const response = await send(
				app,
				"PATCH",
				`${api}/missing`,
				{ name: "Other" },
				await signedIn(app),
			);

			expect(response.status).toBe(404);
		});
	});

	describe("deleting", () => {
		it("removes the connection", async () => {
			const { app } = start();
			const cookie = await signedIn(app);
			const { id } = await create(app, cookie);

			const response = await send(
				app,
				"DELETE",
				`${api}/${id}`,
				undefined,
				cookie,
			);

			expect(response.status).toBe(204);
			expect(
				(await send(app, "GET", `${api}/${id}`, undefined, cookie)).status,
			).toBe(404);
		});

		it("answers 404 for a connection that does not exist", async () => {
			const { app } = start();

			const response = await send(
				app,
				"DELETE",
				`${api}/missing`,
				undefined,
				await signedIn(app),
			);

			expect(response.status).toBe(404);
		});
	});

	describe("another user's connection", () => {
		it.each([
			["GET", undefined],
			["PATCH", { name: "Mine now", password: null }],
			["DELETE", undefined],
		])("answers 404 to %s and leaves it untouched", async (method, body) => {
			const { app, storedPassword, open } = start();
			const ada = await signedIn(app, "ada");
			const password = newPassword();
			const created = await create(app, ada, { ...shop, password });
			const grace = await signedIn(app, "grace");

			const response = await send(
				app,
				method,
				`${api}/${created.id}`,
				body,
				grace,
			);

			expect(response.status).toBe(404);
			const missing = await send(app, method, `${api}/missing`, body, grace);
			expect(missing.status).toBe(404);
			expect(await response.text()).toBe(await missing.text());
			expect(await get(app, ada, created.id)).toEqual(created);
			expect(open(storedPassword(created.id) as SealedSecret)).toBe(password);
		});

		it("is left out of the list", async () => {
			const { app } = start();
			await create(app, await signedIn(app, "ada"));

			const response = await send(
				app,
				"GET",
				api,
				undefined,
				await signedIn(app, "grace"),
			);

			expect(await response.json()).toEqual([]);
		});
	});

	describe("passwords", () => {
		it("does not log or return a raw sealing error", async () => {
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			onTestFinished(() => log.mockRestore());
			const { app } = start((value) => {
				throw new Error(value);
			});
			const cookie = await signedIn(app);
			const password = newPassword();

			const response = await send(
				app,
				"POST",
				api,
				{ ...shop, password },
				cookie,
			);

			expect(response.status).toBe(500);
			expect((await response.text()).includes(password)).toBe(false);
			expect(
				log.mock.calls.flat().some((value) => String(value).includes(password)),
			).toBe(false);
		});
		it("are stored sealed by the secret box", async () => {
			const { app, storedPassword, open } = start();
			const password = newPassword();

			const { id } = await create(app, await signedIn(app), {
				...shop,
				password,
			});

			const stored = storedPassword(id) as SealedSecret;
			expect(stored).toMatch(/^v1\./);
			expect(stored).not.toContain(password);
			expect(open(stored)).toBe(password);
		});

		it("never appear in a response, sealed or not", async () => {
			const { app, storedPassword } = start();
			const cookie = await signedIn(app);
			const password = newPassword();

			const created = await send(
				app,
				"POST",
				api,
				{ ...shop, password },
				cookie,
			);
			const { id } = (await created.clone().json()) as { id: string };
			const responses = [
				created,
				await send(app, "GET", api, undefined, cookie),
				await send(app, "GET", `${api}/${id}`, undefined, cookie),
				await send(app, "PATCH", `${api}/${id}`, { name: "Renamed" }, cookie),
			];

			const sealed = storedPassword(id) as SealedSecret;
			for (const response of responses) {
				const body = await response.text();
				expect(body).toContain('"hasPassword":true');
				expect(body).not.toContain(password);
				expect(body).not.toContain(sealed);
				expect(body).not.toContain('"password"');
			}
		});
	});
});
