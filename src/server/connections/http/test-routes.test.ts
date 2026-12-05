import { randomBytes } from "node:crypto";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
	type DatabaseDriver,
	DriverError,
} from "../../target-databases/domain/port.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";
import { stubDriverFactory } from "../../testing/stub-driver.ts";

const api = "/api/connections";

const shop = {
	engine: "postgres",
	host: "db.internal",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "require",
} as const;

function newPassword() {
	return randomBytes(12).toString("hex");
}

/** The API with PostgreSQL and SQLite on drivers that reach no database, open to several users. */
function start(test?: DatabaseDriver["test"]) {
	const dataDir = newDataDir();
	const { createDriver, drivers } = stubDriverFactory(test);
	const app = startApp({
		dataDir,
		allowSignUp: true,
		supportedEngines: () => ["postgres", "sqlite"],
		createDriver,
	});
	return {
		app,
		createDriver,
		drivers,
		/** The password column as stored on disk. */
		storedPassword(id: string) {
			const file = new Database(join(dataDir, "dbvision.db"), {
				readonly: true,
			});
			try {
				return file
					.prepare("SELECT password FROM connection WHERE id = ?")
					.pluck()
					.get(id) as string;
			} finally {
				file.close();
			}
		},
	};
}

async function signedIn(app: App, name = "ada") {
	return cookieFrom(await signUp(app, credentials(name)));
}

async function save(app: App, cookie: string, password: string | null) {
	const response = await send(
		app,
		"POST",
		api,
		{ ...shop, name: "Shop", password },
		cookie,
	);
	expect(response.status).toBe(201);
	return ((await response.json()) as { id: string }).id;
}

function silenceErrors() {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	onTestFinished(() => log.mockRestore());
	return () => log.mock.calls.flat().map(String).join("\n");
}

describe("GET /api/engines", () => {
	it("answers 401 without a session", async () => {
		const { app } = start();

		const response = await send(app, "GET", "/api/engines");

		expect(response.status).toBe(401);
	});

	it("lists the engines a connection may use", async () => {
		const { app } = start();

		const response = await send(
			app,
			"GET",
			"/api/engines",
			undefined,
			await signedIn(app),
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(["postgres", "sqlite"]);
	});

	it("lists only the engines that have a driver adapter by default", async () => {
		const app = startApp();

		const response = await send(
			app,
			"GET",
			"/api/engines",
			undefined,
			await signedIn(app),
		);

		expect(await response.json()).toEqual(["postgres", "mysql", "mssql"]);
	});
});

describe("POST /api/connections/test", () => {
	it("answers 401 without a session and opens no driver", async () => {
		const { app, createDriver } = start();

		const response = await send(app, "POST", `${api}/test`, shop);

		expect(response.status).toBe(401);
		expect(createDriver).not.toHaveBeenCalled();
	});

	it("tests the settings sent and closes the driver", async () => {
		const { app, createDriver, drivers } = start();
		const password = newPassword();

		const response = await send(
			app,
			"POST",
			`${api}/test`,
			{ ...shop, password },
			await signedIn(app),
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(createDriver).toHaveBeenCalledExactlyOnceWith({ ...shop, password });
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it.each([true, false])(
		"cleans up the probe when a reply is pending: %s",
		async (pending) => {
			const started = Promise.withResolvers<void>();
			const { app, drivers } = start(async () => {
				started.resolve();
				if (pending) await new Promise(() => {});
			});
			const cookie = await signedIn(app);
			vi.useFakeTimers();
			try {
				const response = send(app, "POST", `${api}/test`, shop, cookie);
				await started.promise;
				if (pending) await vi.advanceTimersByTimeAsync(15_000);
				expect(await (await response).json()).toEqual(
					pending
						? {
								ok: false,
								error: {
									code: "timeout",
									message: "The database request timed out.",
								},
							}
						: { ok: true },
				);
				expect(drivers[0]?.close).toHaveBeenCalledOnce();
				expect(vi.getTimerCount()).toBe(0);
			} finally {
				vi.useRealTimers();
			}
		},
	);
	it("accepts a whole form, name included, and saves nothing", async () => {
		const { app } = start();
		const cookie = await signedIn(app);

		const response = await send(
			app,
			"POST",
			`${api}/test`,
			{ ...shop, name: "Shop" },
			cookie,
		);

		expect(await response.json()).toEqual({ ok: true });
		expect(
			await (await send(app, "GET", api, undefined, cookie)).json(),
		).toEqual([]);
	});

	it("returns a safe driver error as a result, without the password sent", async () => {
		const { app, drivers } = start(async () => {
			throw new DriverError(
				"auth",
				'password authentication failed for user "reader"',
			);
		});
		const password = newPassword();

		const response = await send(
			app,
			"POST",
			`${api}/test`,
			{ ...shop, password },
			await signedIn(app),
		);

		expect(response.status).toBe(200);
		const body = await response.text();
		expect(JSON.parse(body)).toEqual({
			ok: false,
			error: {
				code: "auth",
				message: "Database authentication failed.",
			},
		});
		expect(body).not.toContain(password);
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it("neither returns nor logs an error that is not from the database", async () => {
		const logged = silenceErrors();
		const password = newPassword();
		const { app, drivers } = start(async () => {
			throw new TypeError(`cannot read postgres://reader:${password}@db`);
		});

		const response = await send(
			app,
			"POST",
			`${api}/test`,
			{ ...shop, password },
			await signedIn(app),
		);

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "Internal Server Error" });
		expect(logged()).not.toContain(password);
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it.each([
		["settings its engine cannot work with", { engine: "postgres" }],
		["an engine that has no driver", { ...shop, engine: "mysql" }],
		["an engine it does not know", { ...shop, engine: "oracle" }],
		["a port that is not one", { ...shop, port: 70_000 }],
	])("refuses %s and opens no driver", async (_, body) => {
		const { app, createDriver } = start();

		const response = await send(
			app,
			"POST",
			`${api}/test`,
			body,
			await signedIn(app),
		);

		expect(response.status).toBe(400);
		expect(createDriver).not.toHaveBeenCalled();
	});

	it("does not repeat a submitted password in a validation error", async () => {
		const { app } = start();
		const password = newPassword();

		const response = await send(
			app,
			"POST",
			`${api}/test`,
			{ ...shop, port: "5432", password },
			await signedIn(app),
		);

		expect(response.status).toBe(400);
		expect(await response.text()).not.toContain(password);
	});
});

describe("POST /api/connections/:id/test", () => {
	it("answers 401 without a session and opens no driver", async () => {
		const { app, createDriver } = start();

		const response = await send(app, "POST", `${api}/some-id/test`, {});

		expect(response.status).toBe(401);
		expect(createDriver).not.toHaveBeenCalled();
	});

	it("tests the saved connection with its stored password, which stays on the server", async () => {
		const { app, createDriver, drivers, storedPassword } = start();
		const cookie = await signedIn(app);
		const password = newPassword();
		const id = await save(app, cookie, password);

		// No body at all: the list page tests a connection as it is saved.
		const response = await app.request(`${api}/${id}/test`, {
			method: "POST",
			headers: { cookie },
		});

		expect(response.status).toBe(200);
		const body = await response.text();
		expect(JSON.parse(body)).toEqual({ ok: true });
		expect(createDriver).toHaveBeenCalledExactlyOnceWith({ ...shop, password });
		expect(body).not.toContain(password);
		expect(body).not.toContain(storedPassword(id));
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it("tests the fields of the edit form over the saved ones and saves none of them", async () => {
		const { app, createDriver } = start();
		const cookie = await signedIn(app);
		const password = newPassword();
		const id = await save(app, cookie, password);

		const response = await send(
			app,
			"POST",
			`${api}/${id}/test`,
			{ database: "archive", ssl: "verify-full" },
			cookie,
		);

		expect(await response.json()).toEqual({ ok: true });
		expect(createDriver).toHaveBeenCalledWith({
			...shop,
			database: "archive",
			ssl: "verify-full",
			password,
		});
		expect(
			await (await send(app, "GET", `${api}/${id}`, undefined, cookie)).json(),
		).toMatchObject({ database: "shop", ssl: "require" });
	});

	it("tests with the password typed in the form instead of the stored one", async () => {
		const { app, createDriver } = start();
		const cookie = await signedIn(app);
		const id = await save(app, cookie, newPassword());
		const typed = newPassword();

		await send(app, "POST", `${api}/${id}/test`, { password: typed }, cookie);

		expect(createDriver).toHaveBeenCalledWith({ ...shop, password: typed });
	});

	it("tests without a password when the form removes the saved one", async () => {
		const { app, createDriver } = start();
		const cookie = await signedIn(app);
		const id = await save(app, cookie, newPassword());

		await send(app, "POST", `${api}/${id}/test`, { password: null }, cookie);

		expect(createDriver).toHaveBeenCalledWith({ ...shop, password: null });
	});

	it("returns a safe driver error without the stored password, sealed or not", async () => {
		const password = newPassword();
		const { app, storedPassword } = start(async () => {
			throw new DriverError("connection", password);
		});
		const cookie = await signedIn(app);
		const id = await save(app, cookie, password);

		const response = await send(app, "POST", `${api}/${id}/test`, {}, cookie);

		expect(response.status).toBe(200);
		const body = await response.text();
		expect(body.includes(password)).toBe(false);
		expect(JSON.parse(body)).toEqual({
			ok: false,
			error: {
				code: "connection",
				message: "Could not connect to the database.",
			},
		});
		expect(body).not.toContain(password);
		expect(body).not.toContain(storedPassword(id));
	});

	it("neither returns nor logs the stored password when the test fails outside the database", async () => {
		const logged = silenceErrors();
		const password = newPassword();
		const { app, drivers } = start(async () => {
			throw new TypeError(`cannot read postgres://reader:${password}@db`);
		});
		const cookie = await signedIn(app);
		const id = await save(app, cookie, password);

		const response = await send(app, "POST", `${api}/${id}/test`, {}, cookie);

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "Internal Server Error" });
		expect(logged()).not.toContain(password);
		expect(drivers[0]?.close).toHaveBeenCalledOnce();
	});

	it("answers another user's connection like a missing one and opens no driver", async () => {
		const { app, createDriver } = start();
		const id = await save(app, await signedIn(app, "ada"), newPassword());
		const grace = await signedIn(app, "grace");

		const response = await send(app, "POST", `${api}/${id}/test`, {}, grace);

		expect(response.status).toBe(404);
		const missing = await send(app, "POST", `${api}/missing/test`, {}, grace);
		expect(missing.status).toBe(404);
		expect(await response.text()).toBe(await missing.text());
		expect(createDriver).not.toHaveBeenCalled();
	});

	it("refuses a change to an engine that has no driver and opens no driver", async () => {
		const { app, createDriver } = start();
		const cookie = await signedIn(app);
		const id = await save(app, cookie, null);

		const response = await send(
			app,
			"POST",
			`${api}/${id}/test`,
			{ engine: "mssql" },
			cookie,
		);

		expect(response.status).toBe(400);
		expect(createDriver).not.toHaveBeenCalled();
	});
});

describe.each(["POST", "PATCH"] as const)(
	"%s saved connection credentials",
	(method) => {
		it.each([null, ""])(
			"refuses a new server without a replacement password",
			async (password) => {
				const { app, createDriver } = start();
				const cookie = await signedIn(app);
				const id = await save(app, cookie, newPassword());
				const path = method === "POST" ? `${api}/${id}/test` : `${api}/${id}`;
				const response = await send(
					app,
					method,
					path,
					{ host: "backup.internal", password },
					cookie,
				);
				expect(response.status).toBe(400);
				expect(createDriver).not.toHaveBeenCalled();
			},
		);
		it.each([
			{ host: "backup.internal" },
			{ port: 5433 },
			{ user: "analyst" },
			{ engine: "sqlite", file: "shop.db" },
		])("requires an explicit credential choice for %o", async (changes) => {
			const { app, createDriver, storedPassword } = start();
			const cookie = await signedIn(app);
			const id = await save(app, cookie, newPassword());
			const sealed = storedPassword(id);
			const path = method === "POST" ? `${api}/${id}/test` : `${api}/${id}`;
			const denied = await send(app, method, path, changes, cookie);
			expect(denied.status).toBe(400);
			expect(await denied.json()).toEqual({
				error: "Re-enter the password when changing the server or user.",
			});
			expect(createDriver).not.toHaveBeenCalled();
			expect(storedPassword(id) === sealed).toBe(true);
			const password = "engine" in changes ? null : newPassword();
			const allowed = await send(
				app,
				method,
				path,
				{ ...changes, password },
				cookie,
			);
			expect(allowed.status).toBe(200);
			if (method === "PATCH") {
				expect(storedPassword(id) === sealed).toBe(false);
				await send(app, "POST", `${api}/${id}/test`, {}, cookie);
			}
			expect(createDriver).toHaveBeenCalledExactlyOnceWith(
				"engine" in changes ? changes : { ...shop, ...changes, password },
			);
		});
	},
);
