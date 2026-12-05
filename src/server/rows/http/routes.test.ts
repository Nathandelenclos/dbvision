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
const table = { schema: "public", table: "items" };
const catalog: DatabaseStructure = {
	schemas: [
		{
			name: table.schema,
			tables: [
				{
					name: table.table,
					kind: "base table",
					estimatedRows: null,
					columns: [
						{ name: "name", type: "text", nullable: true, default: null },
					],
					primaryKey: [],
					indexes: [],
					foreignKeys: [],
				},
			],
		},
	],
};
const emptyPage: ResultSet = { columns: [], rows: [], truncated: false };

function setup() {
	const introspect = vi.fn(async () => catalog);
	const readPage = vi.fn(async () => emptyPage);
	const createDriver = vi.fn(() => ({ ...stubDriver(), introspect, readPage }));
	const app = startApp({ allowSignUp: true, createDriver });
	return { app, introspect, readPage, createDriver };
}

async function save(app: ReturnType<typeof startApp>) {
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
	return { cookie, path: `${api}/${id}` };
}

it("requires a session before opening a driver", async () => {
	const { app, createDriver } = setup();
	expect((await post(app, `${api}/missing/rows`, table)).status).toBe(401);
	expect(createDriver).not.toHaveBeenCalled();
});

it("reuses the structure cache and hides connections owned by another user", async () => {
	const { app, introspect, readPage } = setup();
	const { cookie, path } = await save(app);
	const other = cookieFrom(await signUp(app, credentials("other")));
	expect(
		(await send(app, "GET", `${path}/structure`, undefined, cookie)).status,
	).toBe(200);
	const denied = await post(app, `${path}/rows`, table, other);
	const missing = await post(app, `${api}/missing/rows`, table, other);
	expect(denied.status).toBe(404);
	expect(missing.status).toBe(404);
	expect(await denied.json()).toEqual(await missing.json());
	expect(readPage).not.toHaveBeenCalled();

	const result = await post(app, `${path}/rows`, table, cookie);
	expect(result.status).toBe(200);
	expect(await result.json()).toEqual({
		columns: [],
		rows: [],
		hasMore: false,
	});
	expect(introspect).toHaveBeenCalledOnce();
	expect(readPage).toHaveBeenCalledWith(
		{ schema: table.schema, name: table.table },
		{ limit: 100, offset: 0 },
		catalog.schemas[0]?.tables[0],
	);
	const page = {
		limit: 500,
		offset: 2,
		orderBy: [{ column: "name", direction: "desc" }],
		filters: [
			{ column: "name", operator: "like", value: "  O'Reilly%  " },
			{ column: "name", operator: "is-not-null" },
		],
	};
	expect(
		(await post(app, `${path}/rows`, { ...table, ...page }, cookie)).status,
	).toBe(200);
	expect(readPage).toHaveBeenLastCalledWith(
		{ schema: table.schema, name: table.table },
		page,
		catalog.schemas[0]?.tables[0],
	);
});

it("rejects malformed paging inputs and maps invalid identifiers", async () => {
	const { app, introspect, readPage } = setup();
	const { cookie, path } = await save(app);
	const read = (input: unknown) => post(app, `${path}/rows`, input, cookie);
	for (const changes of [
		{ limit: 0 },
		{ limit: 501 },
		{ limit: 1.5 },
		{ offset: -1 },
		{ offset: Number.MAX_SAFE_INTEGER + 1 },
		{ orderBy: [{ column: "name", direction: "sideways" }] },
		{ filters: [{ column: "name", operator: "gt", value: null }] },
		{ filters: [{ column: "name", operator: "like", value: 3 }] },
		{ filters: [{ column: "name", operator: "is-null", value: "x" }] },
		{ filters: [{ column: "name", operator: "unknown", value: "x" }] },
	]) {
		expect((await read({ ...table, ...changes })).status).toBe(400);
	}
	expect(introspect).not.toHaveBeenCalled();
	expect((await read({ ...table, table: "missing" })).status).toBe(404);
	expect(
		(
			await read({
				...table,
				filters: [{ column: "missing", operator: "is-null" }],
			})
		).status,
	).toBe(400);
	expect(readPage).not.toHaveBeenCalled();
});

it("caps sorting and filtering entries before opening a driver", async () => {
	const { app, introspect } = setup();
	const { cookie, path } = await save(app);
	const orderBy = Array.from({ length: 17 }, () => ({
		column: "name",
		direction: "asc",
	}));
	const filters = Array.from({ length: 17 }, () => ({
		column: "name",
		operator: "is-null",
	}));
	const read = (input: unknown) => post(app, `${path}/rows`, input, cookie);

	expect((await read({ ...table, orderBy })).status).toBe(400);
	expect((await read({ ...table, filters })).status).toBe(400);
	expect(introspect).not.toHaveBeenCalled();
	expect(
		(
			await read({
				...table,
				orderBy: orderBy.slice(0, 16),
				filters: filters.slice(0, 16),
			})
		).status,
	).toBe(200);
});

it("validates against the replacement catalog if the connection changes during introspection", async () => {
	const { app, introspect, readPage } = setup();
	const { cookie, path } = await save(app);
	const started = Promise.withResolvers<void>();
	const oldCatalog = Promise.withResolvers<DatabaseStructure>();
	introspect.mockImplementationOnce(() => {
		started.resolve();
		return oldCatalog.promise;
	});
	introspect.mockResolvedValueOnce({ schemas: [] });
	const reading = post(app, `${path}/rows`, table, cookie);
	await Promise.race([
		started.promise,
		Promise.resolve(reading).then(() => {
			throw new Error("The rows request finished before introspection started");
		}),
	]);
	const updated = await send(
		app,
		"PATCH",
		path,
		{ database: "another" },
		cookie,
	);
	oldCatalog.resolve(catalog);

	expect(updated.status).toBe(200);
	expect((await reading).status).toBe(404);
	expect(readPage).not.toHaveBeenCalled();
});

it("answers malformed JSON with 400 and hides unexpected failures", async () => {
	const { app, readPage } = setup();
	const { cookie, path } = await save(app);
	const malformed = await app.request(`${path}/rows`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			origin: "http://localhost",
			cookie,
		},
		body: "{",
	});
	expect(malformed.status).toBe(400);
	expect(await malformed.json()).toEqual({
		error: "Malformed JSON in request body",
	});

	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	readPage.mockRejectedValueOnce(new Error("password=hunter2"));
	const failed = await post(app, `${path}/rows`, table, cookie);
	expect(failed.status).toBe(500);
	expect(await failed.json()).toEqual({ error: "Internal Server Error" });
	expect(log).toHaveBeenCalledExactlyOnceWith("Rows request failed");
});

it("maps driver errors without exposing engine diagnostics", async () => {
	const { app, introspect, readPage } = setup();
	const { cookie, path } = await save(app);
	const failure = new DriverError("timeout", "private engine diagnostic");
	introspect.mockRejectedValueOnce(failure);
	readPage.mockRejectedValueOnce(failure);
	for (let attempt = 0; attempt < 2; attempt++) {
		const response = await post(app, `${path}/rows`, table, cookie);
		expect(response.status).toBe(504);
		expect(await response.json()).toEqual({
			error: { code: "timeout", message: "The database request timed out." },
		});
	}
});
