import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Table } from "../server/target-databases/domain/port.ts";
import {
	type Session,
	sessionQuery,
	signUpOpenQuery,
} from "./features/auth/index.ts";
import { App, createAppRouter } from "./router.tsx";

// The auth client keeps the fetch it finds when it is created, so the fake goes in first.
const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});

afterEach(() => {
	cleanup();
	fetchMock.mockReset();
	vi.restoreAllMocks();
});

const ada = { user: { id: "ada", email: "ada@example.com" } } as Session;

/** Makes every request get this answer from the server. */
function serverAnswers(status: number, body: unknown = {}) {
	fetchMock.mockImplementation(
		async () =>
			new Response(JSON.stringify(body), {
				status,
				headers: { "Content-Type": "application/json" },
			}),
	);
}

/** Opens `path` with the server answers already known. `signUpOpen: null` leaves it to ask the server. */
function visit(
	path: string,
	{
		session = null as Session | null,
		signUpOpen = false as boolean | null,
	} = {},
) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { staleTime: Number.POSITIVE_INFINITY, retry: false },
		},
	});
	queryClient.setQueryData(sessionQuery.queryKey, session);
	if (signUpOpen !== null) {
		queryClient.setQueryData(signUpOpenQuery.queryKey, signUpOpen);
	}
	const router = createAppRouter(
		queryClient,
		createMemoryHistory({ initialEntries: [path] }),
	);
	render(<App queryClient={queryClient} router={router} />);
	return router;
}

describe("protected pages", () => {
	it("opens AI settings from the signed-in home", async () => {
		serverAnswers(200, {
			configured: false,
			provider: null,
			model: null,
			baseUrl: null,
			hasKey: false,
		});
		const router = visit("/", { session: ada });

		fireEvent.click(await screen.findByRole("link", { name: "AI settings" }));

		expect(await screen.findByLabelText("API key")).toBeDefined();
		expect(router.state.location.pathname).toBe("/settings/ai");
	});

	it.each([
		"/?tab=recent",
		"/connections",
		"/connections/reporting",
		"/connections/new",
		"/connections/sample/edit",
		"/connections/reporting/tables/sales/items",
		"/connections/reporting/diagram?schema=sales",
		"/settings/ai",
	])(
		"sends a visitor from %s to sign-in, remembering the path",
		async (path) => {
			const router = visit(path);

			expect(
				await screen.findByRole("heading", { name: "Sign in to DBVision" }),
			).toBeDefined();
			expect(router.state.location.pathname).toBe("/login");
			expect(router.state.location.search).toEqual({ redirect: path });
		},
	);

	it.each([
		["/connections/new", "New connection"],
		["/connections/sample/edit", "Edit connection"],
	])("opens %s with the form for a signed-in user", async (path, title) => {
		fetchMock.mockImplementation(async (url: string) => {
			if (url === "/api/engines") return Response.json(["sqlite"]);
			if (url === "/api/connections/sample") {
				return Response.json({
					id: "sample",
					name: "Archive",
					engine: "sqlite",
					file: "archive.db",
					hasPassword: false,
				});
			}
			return new Response(null, { status: 404 });
		});
		visit(path, { session: ada });

		expect(await screen.findByRole("heading", { name: title })).toBeDefined();
		const name = await screen.findByRole<HTMLInputElement>("textbox", {
			name: "Name *",
		});
		expect(name.value).toBe(title === "Edit connection" ? "Archive" : "");
	});

	it("open for a signed-in user", async () => {
		serverAnswers(200, []);
		visit("/", { session: ada });

		expect(
			await screen.findByRole("heading", { name: "DBVision" }),
		).toBeDefined();
		expect(screen.getByText("Signed in as ada@example.com")).toBeDefined();
		fireEvent.click(screen.getByRole("link", { name: "Connections" }));
		expect(await screen.findByText("No connections yet.")).toBeDefined();
	});

	it("opens the selected connection's workspace from the list", async () => {
		fetchMock
			.mockResolvedValueOnce(
				Response.json([
					{ id: "reporting", name: "Reporting", engine: "postgres" },
				]),
			)
			.mockResolvedValueOnce(
				Response.json({ schemas: [{ name: "public", tables: [] }] }),
			);
		const router = visit("/connections", { session: ada });

		fireEvent.click(await screen.findByRole("link", { name: "Reporting" }));

		expect(
			await screen.findByRole("heading", { name: "Connection workspace" }),
		).toBeDefined();
		expect(
			await screen.findByRole("treeitem", { name: "public" }),
		).toBeDefined();
		expect(router.state.location.pathname).toBe("/connections/reporting");
		expect(fetchMock).toHaveBeenLastCalledWith(
			"/api/connections/reporting/structure",
			expect.objectContaining({ method: "GET" }),
		);
	});
});

describe("table detail", () => {
	const detail = {
		name: "items/2026",
		kind: "base table",
		columns: [
			{ name: "id", type: "integer", nullable: false, default: null },
			{ name: "owner_id", type: "bigint", nullable: true, default: "42" },
		],
		primaryKey: ["id"],
		indexes: [{ name: "by_owner", columns: ["owner_id", "id"], unique: true }],
		foreignKeys: [
			{
				name: "owner_fk",
				columns: ["owner_id"],
				references: {
					schema: "account data",
					table: "owners",
					columns: ["id"],
				},
			},
		],
		estimatedRows: 1200,
	} satisfies Table;
	const path = "/connections/reporting/tables/sales%20data/items%2F2026";
	const referencedPath = "/connections/reporting/tables/account%20data/owners";

	const resultColumns = [
		{ name: "id", type: "integer", kind: "number" },
		{ name: "owner_id", type: "bigint", kind: "bigint" },
	];

	function serveData(
		rowsResponse: () => Response | Promise<Response>,
		table: Table = detail,
	) {
		fetchMock.mockImplementation(async (url: string) => {
			if (url.endsWith("/structure")) return Response.json({ schemas: [] });
			return url.endsWith("/rows") ? rowsResponse() : Response.json(table);
		});
	}

	function rowsRequests() {
		return fetchMock.mock.calls
			.filter(([url]) => url.endsWith("/rows"))
			.map(([, options]) => JSON.parse(options.body));
	}

	it("opens the Data tab and defaults to the full primary key in key order", async () => {
		serveData(
			() =>
				Response.json({
					columns: resultColumns,
					rows: [[1, "10"]],
					hasMore: false,
				}),
			{ ...detail, primaryKey: ["owner_id", "id"] },
		);
		const router = visit(path, { session: ada });
		fireEvent.click(await screen.findByRole("link", { name: "Data" }));

		expect(await screen.findByRole("grid")).toBeDefined();
		expect(router.state.location.pathname).toBe(`${decodeURI(path)}/data`);
		expect(
			screen.getByRole("link", { name: "Data" }).getAttribute("aria-current"),
		).toBe("page");
		expect(screen.getByText("1 row loaded · About 1,200 rows")).toBeDefined();
		expect(rowsRequests()).toEqual([
			{
				schema: "sales data",
				table: "items/2026",
				limit: 100,
				offset: 0,
				orderBy: [
					{ column: "owner_id", direction: "asc" },
					{ column: "id", direction: "asc" },
				],
				filters: [],
			},
		]);
	});

	it("loads the next offset once, reports a failed page, and retries that offset", async () => {
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
		let finishPage!: (response: Response) => void;
		const pending = new Promise<Response>((resolve) => {
			finishPage = resolve;
		});
		const rowsResponse = vi
			.fn()
			.mockReturnValueOnce(
				Response.json({
					columns: resultColumns,
					rows: Array.from({ length: 100 }, (_, index) => [index + 1, null]),
					hasMore: true,
				}),
			)
			.mockReturnValueOnce(pending)
			.mockReturnValueOnce(
				Response.json({
					columns: resultColumns,
					rows: [[101, null]],
					hasMore: false,
				}),
			);
		serveData(rowsResponse);
		visit(`${path}/data`, { session: ada });
		const grid = await screen.findByRole("grid");
		const viewport = grid.parentElement;
		if (!viewport) throw new Error("Missing scroll viewport");
		fireEvent.scroll(viewport, { target: { scrollTop: 3072 } });
		await waitFor(() =>
			expect(rowsRequests().map(({ offset }) => offset)).toEqual([0, 100]),
		);
		fireEvent.scroll(viewport, { target: { scrollTop: 0 } });
		fireEvent.scroll(viewport, { target: { scrollTop: 3072 } });
		expect(rowsResponse).toHaveBeenCalledTimes(2);
		finishPage(
			Response.json(
				{ error: { code: "timeout", message: "private engine message" } },
				{ status: 504 },
			),
		);

		expect((await screen.findByRole("alert")).textContent).toContain(
			"Could not load more rows. (timeout)",
		);
		expect(screen.queryByText("private engine message")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(
			await screen.findByText("101 rows loaded · About 1,200 rows"),
		).toBeDefined();
		expect(rowsRequests().map(({ offset }) => offset)).toEqual([0, 100, 100]);
	});

	it("applies filter values as data and resets the grid and offset when filters or sort change", async () => {
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
		serveData(() =>
			Response.json({
				columns: resultColumns,
				rows: [[1, "10"]],
				hasMore: false,
			}),
		);
		visit(`${path}/data`, { session: ada });
		const originalGrid = await screen.findByRole("grid");
		fireEvent.click(screen.getByRole("button", { name: "10" }));
		expect(screen.getByText("owner_id · Row 1")).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		fireEvent.change(screen.getByLabelText("Column"), {
			target: { value: "owner_id" },
		});
		fireEvent.change(screen.getByLabelText("Operator"), {
			target: { value: "like" },
		});
		const value = "literal % ' value";
		fireEvent.change(screen.getByLabelText("Value"), { target: { value } });
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		fireEvent.change(
			within(screen.getByRole("group", { name: "Filter 2" })).getByLabelText(
				"Operator",
			),
			{
				target: { value: "is-not-null" },
			},
		);
		fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
		await waitFor(() => expect(rowsRequests()).toHaveLength(2));
		expect(rowsRequests()[1]).toMatchObject({
			offset: 0,
			filters: [
				{ column: "owner_id", operator: "like", value },
				{ column: "id", operator: "is-not-null" },
			],
		});
		expect(await screen.findByRole("grid")).not.toBe(originalGrid);
		expect(screen.queryByText("owner_id · Row 1")).toBeNull();

		const sortHeader = screen.getByRole("button", { name: "Sort by owner_id" });
		for (const direction of ["asc", "desc"]) {
			fireEvent.click(screen.getByRole("button", { name: "Sort by owner_id" }));
			await screen.findByRole("grid");
			// The header stays mounted, so keyboard focus survives a sort.
			expect(screen.getByRole("button", { name: "Sort by owner_id" })).toBe(
				sortHeader,
			);
			expect(rowsRequests().at(-1)).toMatchObject({
				offset: 0,
				orderBy: [
					{ column: "owner_id", direction },
					{ column: "id", direction: "asc" },
				],
			});
		}
		fireEvent.click(screen.getByRole("button", { name: "Sort by owner_id" }));
		const defaultSort = await screen.findByRole("button", {
			name: "Sort by owner_id",
		});
		expect(defaultSort.closest("th")?.getAttribute("aria-sort")).toBeNull();
		expect(rowsRequests().at(-1)).toMatchObject({
			offset: 0,
			orderBy: [{ column: "id", direction: "asc" }],
		});
	});

	it("warns when there is no primary key and renders the empty state", async () => {
		serveData(
			() => Response.json({ columns: resultColumns, rows: [], hasMore: false }),
			{ ...detail, primaryKey: [], estimatedRows: null },
		);
		visit(`${path}/data`, { session: ada });
		expect(await screen.findByText("No rows found.")).toBeDefined();
		expect(screen.getByText(/No primary key/)).toBeDefined();
		expect(rowsRequests()[0].orderBy).toEqual([]);
	});

	it("caps sort and filter entries at the API limit", async () => {
		const primaryKey = Array.from({ length: 17 }, (_, index) => `id${index}`);
		serveData(
			() => Response.json({ columns: resultColumns, rows: [], hasMore: false }),
			{
				...detail,
				primaryKey,
				columns: primaryKey.map((name) => ({
					name,
					type: "integer",
					nullable: false,
					default: null,
				})),
			},
		);
		visit(`${path}/data`, { session: ada });
		const addFilter = await screen.findByRole("button", { name: "Add filter" });
		for (let index = 0; index < 16; index++) fireEvent.click(addFilter);
		expect((addFilter as HTMLButtonElement).disabled).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
		await waitFor(() => expect(rowsRequests().at(-1).filters).toHaveLength(16));
		expect(
			rowsRequests()
				.at(-1)
				.orderBy.map(({ column }: { column: string }) => column),
		).toEqual(primaryKey.slice(0, 16));
		expect(
			screen.getByText(/This sort exceeds the column limit/),
		).toBeDefined();
	});

	it("shows a local first-page error and ignores unrecognized driver codes", async () => {
		let finishPage!: (response: Response) => void;
		const pending = new Promise<Response>((resolve) => {
			finishPage = resolve;
		});
		serveData(
			vi
				.fn()
				.mockReturnValueOnce(pending)
				.mockReturnValueOnce(
					Response.json({ columns: resultColumns, rows: [], hasMore: false }),
				),
		);
		visit(`${path}/data`, { session: ada });
		expect(await screen.findByText("Loading rows…")).toBeDefined();
		finishPage(
			Response.json(
				{
					error: { code: "constructor", message: "private engine message" },
				},
				{ status: 502 },
			),
		);
		expect((await screen.findByRole("alert")).textContent).toBe(
			"Could not load rows.",
		);
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(await screen.findByText("No rows found.")).toBeDefined();
		expect(rowsRequests().map(({ offset }) => offset)).toEqual([0, 0]);
	});

	it("opens the table from the keyboard, reuses loaded columns, and follows a cross-schema FK", async () => {
		fetchMock
			.mockResolvedValueOnce(
				Response.json({
					schemas: [
						{
							name: "sales data",
							tables: [{ name: detail.name, kind: detail.kind }],
						},
					],
				}),
			)
			.mockResolvedValueOnce(Response.json(detail))
			.mockResolvedValueOnce(
				Response.json({
					...detail,
					name: "owners",
					estimatedRows: null,
					columns: [],
					primaryKey: [],
					indexes: [],
					foreignKeys: [],
				} satisfies Table),
			);
		const router = visit("/connections/reporting", { session: ada });

		const schema = await screen.findByRole("treeitem", { name: "sales data" });
		schema.focus();
		fireEvent.keyDown(schema, { key: "ArrowRight" });
		fireEvent.keyDown(schema, { key: "ArrowRight" });
		const item = screen.getByRole("treeitem", { name: detail.name });
		expect(document.activeElement).toBe(item);
		fireEvent.keyDown(item, { key: "ArrowRight" });
		await screen.findByRole("treeitem", { name: "owner_id" });
		fireEvent.keyDown(item, { key: "Enter" });

		expect(
			await screen.findByRole("heading", { name: "sales data.items/2026" }),
		).toBeDefined();
		expect(router.state.location.publicHref).toBe(path);
		expect(
			screen
				.getByRole("link", { name: "Structure" })
				.getAttribute("aria-current"),
		).toBe("page");
		expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
			"/api/connections/reporting/structure",
			"/api/connections/reporting/tables/sales%20data/items%2F2026",
		]);
		expect(screen.getByText("About 1,200 rows")).toBeDefined();
		const columns = within(screen.getByRole("table", { name: "Columns" }));
		expect(
			columns.getByRole("columnheader", { name: "Type" }).getAttribute("scope"),
		).toBe("col");
		expect(
			columns.getByRole("rowheader", { name: "id" }).getAttribute("scope"),
		).toBe("row");
		expect(
			columns.getByRole("row", { name: /id integer No None Yes/ }),
		).toBeDefined();
		expect(
			columns.getByRole("row", { name: /owner_id bigint Yes 42 No/ }),
		).toBeDefined();
		const indexes = within(screen.getByRole("table", { name: "Indexes" }));
		expect(
			indexes.getByRole("row", { name: /by_owner owner_id, id Yes/ }),
		).toBeDefined();
		const foreignKeys = within(
			screen.getByRole("table", { name: "Foreign keys" }),
		);
		const reference = foreignKeys.getByRole("link", {
			name: "account data.owners",
		});
		expect(reference.tabIndex).toBe(0);
		expect(reference.getAttribute("href")).toBe(referencedPath);
		fireEvent.click(reference);

		const heading = await screen.findByRole("heading", {
			name: "account data.owners",
		});
		expect(document.activeElement).toBe(heading);
		expect(router.state.location.publicHref).toBe(referencedPath);
		expect(
			await screen.findByText("Estimated row count unknown"),
		).toBeDefined();
		expect(fetchMock).toHaveBeenLastCalledWith(
			`/api${referencedPath}`,
			expect.objectContaining({ method: "GET" }),
		);
		expect(screen.getByText("No columns found.")).toBeDefined();
		expect(screen.getByText("No indexes found.")).toBeDefined();
		expect(screen.getByText("No foreign keys found.")).toBeDefined();
	});

	it.each([
		["timeout", "Could not load table. (timeout)"],
		["constructor", "Could not load table."],
	])(
		"announces loading and shows a local error for %s",
		async (code, message) => {
			let respond = (_response: Response) => {};
			fetchMock.mockImplementation((url: string) =>
				url.endsWith("/structure")
					? Promise.resolve(
							Response.json({ schemas: [{ name: "sales data", tables: [] }] }),
						)
					: new Promise<Response>((resolve) => {
							respond = resolve;
						}),
			);
			visit(path, { session: ada });

			expect(await screen.findByText("Loading table…")).toBeDefined();
			respond(
				Response.json(
					{ error: { code, message: "private engine diagnostic" } },
					{ status: 504 },
				),
			);
			expect((await screen.findByRole("alert")).textContent).toBe(message);
			expect(screen.queryByText("private engine diagnostic")).toBeNull();
		},
	);
	it("tells the user the table is gone when it was dropped since the tree loaded", async () => {
		fetchMock.mockImplementation(async (url: string) =>
			url.endsWith("/structure")
				? Response.json({ schemas: [{ name: "sales data", tables: [] }] })
				: Response.json({ error: { message: "private" } }, { status: 404 }),
		);
		visit(path, { session: ada });

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Table not found. Refresh the structure if it was dropped.",
		);
		expect(
			fetchMock.mock.calls.filter(([url]) => url === `/api${path}`),
		).toHaveLength(1);
	});

	it("reaches tables whose names hold reserved URL characters", async () => {
		const schema = `50%"s'`;
		const table = "a b/c%2Fd?#";
		const target = `${encodeURIComponent(schema)}/${encodeURIComponent(table)}`;
		fetchMock.mockImplementation(async (url: string) =>
			url.endsWith("/structure")
				? Response.json({ schemas: [{ name: schema, tables: [] }] })
				: Response.json({
						...detail,
						columns: [],
						indexes: [],
						foreignKeys: [
							{
								name: "self_fk",
								columns: ["id"],
								references: { schema, table, columns: ["id"] },
							},
						],
					} satisfies Table),
		);
		const router = visit(`/connections/reporting/tables/${target}`, {
			session: ada,
		});

		expect(
			await screen.findByRole("heading", { name: `${schema}.${table}` }),
		).toBeDefined();
		const link = await screen.findByRole("link", {
			name: `${schema}.${table}`,
		});
		expect(link.getAttribute("href")).toBe(
			`/connections/reporting/tables/${target}`,
		);
		fireEvent.click(link);
		await waitFor(() =>
			expect(fetchMock).toHaveBeenLastCalledWith(
				`/api/connections/reporting/tables/${target}`,
				expect.anything(),
			),
		);
		expect(router.state.location.publicHref).toBe(
			`/connections/reporting/tables/${target}`,
		);
	});
});

describe("sign-in page", () => {
	function signIn(email: string, password: string) {
		fireEvent.change(screen.getByLabelText("Email"), {
			target: { value: email },
		});
		fireEvent.change(screen.getByLabelText("Password"), {
			target: { value: password },
		});
		fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
	}

	it("takes a user with the right password to the page they asked for", async () => {
		fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			const body = url.includes("/sign-in/")
				? { redirect: false, token: "session-token", user: ada.user }
				: { session: { userId: "ada" }, user: ada.user };
			return Response.json(body);
		});
		const router = visit("/login?redirect=%2F%3Ftab%3Drecent");

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		signIn("ada@example.com", "correct horse");

		expect(
			await screen.findByText("Signed in as ada@example.com"),
		).toBeDefined();
		expect(router.state.location.pathname).toBe("/");
		expect(router.state.location.search).toEqual({ tab: "recent" });
	});

	it("tells the user their email or password is wrong and keeps them out", async () => {
		serverAnswers(401, {
			code: "INVALID_EMAIL_OR_PASSWORD",
			message: "Invalid email or password",
		});
		const router = visit("/login?redirect=%2F");

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		signIn("ada@example.com", "wrong horse");

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Wrong email or password.",
		);
		expect(router.state.location.pathname).toBe("/login");
		expect(screen.queryByText(/Signed in as/)).toBeNull();
	});
});

describe("sign-out", () => {
	it("tells the user when it failed and keeps them on the page", async () => {
		serverAnswers(500);
		const router = visit("/", { session: ada });

		fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Sign-out failed. Try again in a moment.",
		);
		expect(router.state.location.pathname).toBe("/");
	});
});

describe("sign-up page", () => {
	it("is offered from sign-in while sign-up is open", async () => {
		visit("/login", { signUpOpen: true });

		expect(
			await screen.findByRole("link", { name: "Create one" }),
		).toBeDefined();
	});

	it("lets a visitor create an account while sign-up is open", async () => {
		visit("/signup", { signUpOpen: true });

		expect(
			await screen.findByRole("heading", {
				name: "Create your DBVision account",
			}),
		).toBeDefined();
	});

	it("is hidden once sign-up is closed", async () => {
		const router = visit("/signup", { signUpOpen: false });

		expect(
			await screen.findByRole("heading", { name: "Sign in to DBVision" }),
		).toBeDefined();
		await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
		expect(screen.queryByRole("link", { name: "Create one" })).toBeNull();
	});

	it("leaves sign-in available when the server cannot say whether sign-up is open", async () => {
		fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
		const router = visit("/login", { signUpOpen: null });

		await waitFor(() =>
			expect(
				router.options.context.queryClient.getQueryState(
					signUpOpenQuery.queryKey,
				)?.status,
			).toBe("error"),
		);
		expect(screen.getByRole("button", { name: "Sign in" })).toBeDefined();
		expect(screen.queryByRole("link", { name: "Create one" })).toBeNull();
	});
});
