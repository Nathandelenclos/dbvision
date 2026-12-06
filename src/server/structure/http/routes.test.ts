import { expect, it, vi } from "vitest";
import { DriverError, type Table } from "../../target-databases/domain/port.ts";
import {
	type App,
	cookieFrom,
	credentials,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";
import { stubDriver } from "../../testing/stub-driver.ts";

const api = "/api/connections";
const table = {
	name: "items/2026",
	kind: "base table",
	columns: [{ name: "id", type: "integer", nullable: false, default: null }],
	primaryKey: ["id"],
	indexes: [{ name: "items_idx", columns: ["id"], unique: true }],
	foreignKeys: [],
	estimatedRows: 25,
} satisfies Table;
const schema = "sales data";
const tablePath = `tables/${encodeURIComponent(schema)}/${encodeURIComponent(table.name)}`;
const endpoints = [
	["GET", "structure"],
	["GET", tablePath],
	["POST", "structure/refresh"],
	["GET", "diagram"],
] as const;

function setup() {
	const introspect = vi.fn(async () => ({
		schemas: [{ name: schema, tables: [table] }],
	}));
	const createDriver = vi.fn(() => ({ ...stubDriver(), introspect }));
	const app = startApp({
		createDriver,
		allowSignUp: true,
		supportedEngines: () => ["postgres"],
	});
	return { app, introspect, createDriver };
}

async function save(app: App) {
	const cookie = cookieFrom(await signUp(app, credentials("owner")));
	const saved = await send(
		app,
		"POST",
		api,
		{
			name: "Shop",
			engine: "postgres",
			host: "shop.internal",
			port: 5432,
			database: "shop",
			user: "reader",
			ssl: "require",
		},
		cookie,
	);
	expect(saved.status).toBe(201);
	const { id } = (await saved.json()) as { id: string };
	const path = `${api}/${id}`;
	return { cookie, path };
}

it("requires a session on all endpoints", async () => {
	const { app, createDriver } = setup();
	for (const [method, endpoint] of endpoints) {
		expect((await send(app, method, `${api}/any-id/${endpoint}`)).status).toBe(
			401,
		);
	}
	expect(createDriver).not.toHaveBeenCalled();
});

it("treats a cached connection owned by someone else as missing on all endpoints", async () => {
	const { app, introspect } = setup();
	const { cookie, path } = await save(app);
	const other = cookieFrom(await signUp(app, credentials("other")));
	expect(
		(await send(app, "GET", `${path}/structure`, undefined, cookie)).status,
	).toBe(200);

	for (const [method, endpoint] of endpoints) {
		const denied = await send(
			app,
			method,
			`${path}/${endpoint}`,
			undefined,
			other,
		);
		const missing = await send(
			app,
			method,
			`${api}/missing/${endpoint}`,
			undefined,
			other,
		);
		expect(denied.status).toBe(404);
		expect(missing.status).toBe(404);
		expect(await denied.json()).toEqual(await missing.json());
	}
	expect(
		(await send(app, "GET", `${path}/structure`, undefined, cookie)).status,
	).toBe(200);
	expect(introspect).toHaveBeenCalledOnce();
});

it("reuses the catalog for encoded table names, and returns 404 for an unknown schema or table", async () => {
	const { app, introspect } = setup();
	const { cookie, path } = await save(app);
	const get = (endpoint: string) =>
		send(app, "GET", `${path}/${endpoint}`, undefined, cookie);

	expect(await (await get("structure")).json()).toEqual({
		schemas: [
			{
				name: schema,
				tables: [{ name: table.name, kind: table.kind, estimatedRows: 25 }],
			},
		],
	});
	expect(await (await get(tablePath)).json()).toEqual(table);
	expect((await get("tables/missing/items")).status).toBe(404);
	expect(
		(await get(`tables/${encodeURIComponent(schema)}/missing`)).status,
	).toBe(404);
	expect(introspect).toHaveBeenCalledOnce();
});

it("evicts after refresh, update, and delete, and refresh leaves introspection lazy", async () => {
	const { app, createDriver, introspect } = setup();
	const { cookie, path } = await save(app);
	const get = () => send(app, "GET", `${path}/structure`, undefined, cookie);

	expect(
		(await send(app, "POST", `${path}/structure/refresh`, undefined, cookie))
			.status,
	).toBe(204);
	expect(createDriver).not.toHaveBeenCalled();
	expect((await get()).status).toBe(200);
	expect(
		(await send(app, "POST", `${path}/structure/refresh`, undefined, cookie))
			.status,
	).toBe(204);
	expect(introspect).toHaveBeenCalledOnce();
	expect((await get()).status).toBe(200);
	expect(introspect).toHaveBeenCalledTimes(2);

	expect(
		(await send(app, "PATCH", path, { database: "another" }, cookie)).status,
	).toBe(200);
	expect((await get()).status).toBe(200);
	expect(introspect).toHaveBeenCalledTimes(3);
	expect((await send(app, "DELETE", path, undefined, cookie)).status).toBe(204);
	expect((await get()).status).toBe(404);
	expect(introspect).toHaveBeenCalledTimes(3);
});

it("maps driver failures to their public HTTP response and retries on the next read", async () => {
	const { app, introspect } = setup();
	const { cookie, path } = await save(app);
	introspect.mockRejectedValueOnce(
		new DriverError("timeout", "private engine diagnostic"),
	);
	const get = () => send(app, "GET", `${path}/structure`, undefined, cookie);
	const response = await get();

	expect(response.status).toBe(504);
	expect(await response.json()).toEqual({
		error: { code: "timeout", message: "The database request timed out." },
	});
	expect((await get()).status).toBe(200);
});

it("reads the diagram through the shared catalog and filters by an encoded schema", async () => {
	const { app, introspect } = setup();
	const { cookie, path } = await save(app);
	const get = (endpoint: string) =>
		send(app, "GET", `${path}/${endpoint}`, undefined, cookie);

	expect((await get("structure")).status).toBe(200);
	const response = await get(`diagram?schema=${encodeURIComponent(schema)}`);
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		tables: [
			{
				schema,
				name: table.name,
				kind: table.kind,
				columns: [{ name: "id", type: "integer", primaryKey: true }],
			},
		],
		relations: [],
	});
	const missing = await get("diagram?schema=missing");
	expect(missing.status).toBe(404);
	expect(await missing.json()).toEqual({ error: "Schema not found" });
	expect((await get("diagram?schema=sales&schema=archive")).status).toBe(400);
	expect(introspect).toHaveBeenCalledOnce();
});

it("returns the public driver code when the diagram catalog fails", async () => {
	const { app, introspect } = setup();
	const { cookie, path } = await save(app);
	introspect.mockRejectedValueOnce(
		new DriverError("timeout", "private engine diagnostic"),
	);
	const response = await send(app, "GET", `${path}/diagram`, undefined, cookie);

	expect(response.status).toBe(504);
	expect(await response.json()).toEqual({
		error: { code: "timeout", message: "The database request timed out." },
	});
});
