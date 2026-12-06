import { QueryClient } from "@tanstack/react-query";
import {
	createBrowserHistory,
	createMemoryHistory,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Table } from "../server/target-databases/domain/port.ts";
import {
	type Session,
	sessionQuery,
	signUpOpenQuery,
} from "./features/auth/index.ts";
import {
	connectionsQuery,
	type SavedConnection,
} from "./features/connections/index.ts";
import { tabStorageKey } from "./lib/workbench-storage.ts";
import { App, createAppRouter } from "./router.tsx";

// The auth client keeps the fetch it finds when it is created, so the fake goes in first.
const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});

afterEach(() => {
	cleanup();
	window.history.replaceState(null, "", "/");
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

const reporting = {
	id: "reporting",
	name: "Reporting",
	engine: "postgres",
	aiDataMode: "schema",
	host: "reports.example.com",
	port: 5432,
	database: "shop",
	file: null,
} as SavedConnection;

/**
 * Opens `path` with the server answers already known. `signUpOpen: null` leaves it to ask the server.
 * The shell reads the connections list, so a signed-in visit starts with it cached.
 * `connections: undefined` leaves it to the test's queued answers.
 */
function visit(
	path: string,
	{
		session = null as Session | null,
		signUpOpen = false as boolean | null,
		browser = false,
		connections = [] as SavedConnection[] | undefined,
	} = {},
) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { staleTime: Number.POSITIVE_INFINITY, retry: false },
		},
	});
	queryClient.setQueryData(sessionQuery.queryKey, session);
	if (session && connections) {
		queryClient.setQueryData(
			connectionsQuery(session.user.id).queryKey,
			connections,
		);
	}
	if (signUpOpen !== null) {
		queryClient.setQueryData(signUpOpenQuery.queryKey, signUpOpen);
	}
	if (browser) window.history.replaceState(null, "", path);
	const history = browser
		? createBrowserHistory()
		: createMemoryHistory({ initialEntries: [path] });
	onTestFinished(() => history.destroy());
	const router = createAppRouter(queryClient, history);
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
		const router = visit("/", { session: ada, connections: [reporting] });

		fireEvent.click(await screen.findByRole("link", { name: "AI settings" }));

		expect(await screen.findByLabelText("API key")).toBeDefined();
		expect(router.state.location.pathname).toBe("/settings/ai");
	});

	it("opens the account and appearance page on its own route, apart from AI settings", async () => {
		const router = visit("/settings/account", {
			session: ada,
			connections: [reporting],
		});

		expect(
			await screen.findByRole("heading", {
				name: "Account and appearance",
				level: 1,
			}),
		).toBeDefined();
		expect(screen.getByText("ada@example.com")).toBeDefined();
		expect(screen.getByLabelText("Theme")).toBeDefined();
		expect(document.title).toBe("Account and appearance | DBVision");
		expect(screen.queryByLabelText("API key")).toBeNull();
		fireEvent.click(screen.getByRole("link", { name: "Back to home" }));
		await waitFor(() => expect(router.state.location.pathname).toBe("/"));
	});

	it("keeps only the AI settings on /settings/ai", async () => {
		serverAnswers(200, {
			configured: false,
			provider: null,
			model: null,
			baseUrl: null,
			hasKey: false,
		});
		visit("/settings/ai", { session: ada, connections: [reporting] });

		expect(
			await screen.findByRole("heading", { name: "AI settings", level: 1 }),
		).toBeDefined();
		expect(await screen.findByLabelText("API key")).toBeDefined();
		expect(screen.queryByLabelText("Theme")).toBeNull();
		expect(
			screen.queryByRole("heading", { name: "Account and appearance" }),
		).toBeNull();
		expect(document.title).toBe("AI settings | DBVision");
	});

	it("opens MCP client settings from the signed-in home", async () => {
		serverAnswers(200, []);
		const router = visit("/", { session: ada, connections: [reporting] });

		fireEvent.click(await screen.findByRole("link", { name: "MCP clients" }));

		expect(await screen.findByText("No authorized MCP clients.")).toBeDefined();
		expect(router.state.location.pathname).toBe("/settings/mcp-clients");
	});

	it.each([
		"/?tab=recent",
		"/connections",
		"/consent",
		"/connections/reporting",
		"/connections/new",
		"/connections/sample/edit",
		"/connections/reporting/tables/sales/items",
		"/connections/reporting/diagram?schema=sales",
		"/settings/ai",
		"/settings/account",
		"/settings/mcp-clients",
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
		const connection = {
			id: "reporting",
			name: "Reporting",
			engine: "postgres",
		};
		fetchMock.mockImplementation(async (url: string) => {
			if (url === "/api/connections/reporting")
				return Response.json(connection);
			return Response.json({ schemas: [{ name: "public", tables: [] }] });
		});
		const router = visit("/connections", {
			session: ada,
			connections: [reporting],
		});

		fireEvent.click(await screen.findByRole("link", { name: "Reporting" }));

		expect(
			await screen.findByRole("heading", { name: "Reporting" }),
		).toBeDefined();
		expect(
			await screen.findByRole("treeitem", { name: "public" }),
		).toBeDefined();
		expect(router.state.location.pathname).toBe("/connections/reporting");
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/connections/reporting/structure",
			expect.objectContaining({ method: "GET" }),
		);
	});

	it("points an empty connection to the SQL editor", async () => {
		fetchMock.mockImplementation(async (url: string) => {
			if (url === "/api/connections/reporting")
				return Response.json({ name: "Reporting" });
			return Response.json({ schemas: [{ name: "public", tables: [] }] });
		});
		visit("/connections/reporting", { session: ada });

		expect(await screen.findByText("No tables or views found.")).toBeDefined();
		const openSql = screen.getAllByRole("link", { name: "Open SQL editor" });
		expect(openSql.at(-1)?.getAttribute("href")).toBe(
			"/connections/reporting/sql",
		);
		expect(
			screen.queryByRole("table", { name: "Tables and views" }),
		).toBeNull();
	});

	it("lists data links, estimates and shortcuts on a direct connection visit", async () => {
		fetchMock.mockImplementation(async (url: string) => {
			if (url === "/api/connections/reporting")
				return Response.json({ name: "Reporting" });
			return Response.json({
				schemas: [
					{
						name: "public",
						tables: [
							{ name: "orders", kind: "base table", estimatedRows: 1200 },
							{ name: "calendar", kind: "base table", estimatedRows: 0 },
							{ name: "totals", kind: "view", estimatedRows: null },
						],
					},
				],
			});
		});
		visit("/connections/reporting", { session: ada });

		expect(
			await screen.findByRole("heading", { name: "Reporting", level: 1 }),
		).toBeDefined();
		const catalog = within(
			await screen.findByRole("table", { name: "Tables and views" }),
		);
		expect(
			catalog.getByRole("link", { name: "orders" }).getAttribute("href"),
		).toBe("/connections/reporting/tables/public/orders/data");
		expect(catalog.getByRole("row", { name: /orders.*1,200/ })).toBeDefined();
		expect(catalog.getByRole("row", { name: /calendar.*0/ })).toBeDefined();
		expect(
			within(catalog.getByRole("row", { name: /totals.*View/ })).getByRole(
				"cell",
				{ name: "Estimate unavailable" },
			),
		).toBeDefined();
		const shortcuts = within(
			screen.getByRole("navigation", { name: "Connection shortcuts" }),
		);
		// Distinct from the activity bar links, which keep the short names.
		for (const [name, path] of [
			["Open SQL editor", "sql"],
			["Open chat", "chat"],
			["Open diagram", "diagram"],
		]) {
			expect(shortcuts.getByRole("link", { name }).getAttribute("href")).toBe(
				`/connections/reporting/${path}`,
			);
		}
	});
});

function authorizationSearch(
	clientId = "https://client.example/metadata.json",
	redirectUri = "http://127.0.0.1:3838/callback",
) {
	const params = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		scope: "openid profile email offline_access",
	});
	for (const name of [...params.keys(), "ba_param"]) {
		params.append("ba_param", name);
	}
	params.set("sig", "signed-request");
	return params.toString();
}

function authPostBody(path: string) {
	const call = fetchMock.mock.calls.find(
		([url]) => new URL(url, window.location.origin).pathname === path,
	);
	if (!call) throw new Error(`No request to ${path}`);
	expect(call[1].method.toUpperCase()).toBe("POST");
	return JSON.parse(call[1].body);
}

describe("MCP consent", () => {
	function serveConsent(clientUri: string, consentResponse?: Response) {
		fetchMock.mockImplementation(async (input: string) => {
			const url = new URL(input, window.location.origin);
			switch (url.pathname) {
				case "/api/auth/oauth2/public-client":
					return Response.json({
						client_id: url.searchParams.get("client_id"),
						client_name: "<b>Database assistant</b>",
						client_uri: clientUri,
						logo_uri: "https://client.example/logo.png",
					});
				case "/api/connections":
					return Response.json([{ id: "reports", name: "Reports" }]);
				case "/api/mcp/access":
					return Response.json({ url: "#decided" });
				case "/api/auth/oauth2/consent":
					return (
						consentResponse ??
						Response.json({ redirect: true, url: "#decided" })
					);
				default:
					return new Response(null, { status: 404 });
			}
		});
	}

	function visitConsent(search = authorizationSearch()) {
		return visit(`/consent?${search}`, { session: ada, browser: true });
	}

	it("shows the client, callback, permissions and connections before a decision", async () => {
		const clientUri = "https://client.example/about";
		serveConsent(clientUri);
		visitConsent();

		const heading = await screen.findByRole("heading", {
			name: "Authorize an MCP client",
		});
		expect(await screen.findByText("Reports")).toBeDefined();
		expect(document.activeElement).toBe(heading);
		expect(screen.getByText("<b>Database assistant</b>")).toBeDefined();
		expect(screen.getByText("client.example")).toBeDefined();
		expect(screen.getByText("127.0.0.1:3838")).toBeDefined();
		expect(screen.getByText("Identify your DBVision account")).toBeDefined();
		expect(screen.getByText("Read your profile information")).toBeDefined();
		expect(screen.getByText("Read your email address")).toBeDefined();
		expect(screen.getByText("Keep access when you are offline")).toBeDefined();
		const website = screen.getByRole("link", { name: clientUri });
		expect(website.getAttribute("href")).toBe(clientUri);
		expect(website.getAttribute("rel")).toBe("noopener noreferrer");
		expect(document.querySelector("img")).toBeNull();
	});

	it("identifies dynamic registration and renders a non-HTTPS website as text", async () => {
		const clientUri = "http://client.example/about";
		serveConsent(clientUri);
		visitConsent(authorizationSearch("generated-client-id"));

		expect(await screen.findByText("Dynamically registered")).toBeDefined();
		expect(screen.getByText(clientUri)).toBeDefined();
		expect(screen.queryByRole("link", { name: clientUri })).toBeNull();
	});

	it("shows the application scheme for a native callback without a host", async () => {
		serveConsent("https://client.example/about");
		visitConsent(authorizationSearch(undefined, "example.client:/callback"));

		expect(await screen.findByText("example.client")).toBeDefined();
	});

	it.each([
		["Accept", true],
		["Deny", false],
	])(
		"sends the signed authorization request when the user clicks %s",
		async (label, accept) => {
			serveConsent("https://client.example/about");
			const search = authorizationSearch();
			visitConsent(search);

			// Accepting needs a connection; denying needs nothing.
			if (accept) fireEvent.click(await screen.findByLabelText("Reports"));
			fireEvent.click(await screen.findByRole("button", { name: label }));

			await waitFor(() => expect(window.location.hash).toBe("#decided"));
			if (accept) {
				expect(authPostBody("/api/mcp/access")).toEqual({
					oauthQuery: search,
					connectionIds: ["reports"],
				});
			} else {
				expect(authPostBody("/api/auth/oauth2/consent")).toEqual({
					accept: false,
					oauth_query: search,
				});
			}
		},
	);

	it("locks both decisions once one was accepted by the server", async () => {
		serveConsent("https://client.example/about");
		visitConsent();

		fireEvent.click(await screen.findByLabelText("Reports"));
		fireEvent.click(screen.getByRole("button", { name: "Accept" }));
		await waitFor(() => expect(window.location.hash).toBe("#decided"));

		const accept = screen.getByRole<HTMLButtonElement>("button", {
			name: "Accept",
		});
		const deny = screen.getByRole<HTMLButtonElement>("button", {
			name: "Deny",
		});
		expect([accept.disabled, deny.disabled]).toEqual([true, true]);
		fireEvent.click(deny);
		expect(
			fetchMock.mock.calls.filter(([url]) =>
				["/api/mcp/access", "/api/auth/oauth2/consent"].includes(
					new URL(url, window.location.origin).pathname,
				),
			),
		).toHaveLength(1);
	});

	it("clears the selection when a new consent request opens on the same route", async () => {
		serveConsent("https://client.example/about");
		const router = visitConsent();
		const reports = await screen.findByRole<HTMLInputElement>("checkbox", {
			name: "Reports",
		});
		fireEvent.click(reports);
		expect(reports.checked).toBe(true);

		const next = new URLSearchParams(authorizationSearch());
		next.set("sig", "different-request");
		router.history.push(`/consent?${next}`);

		await waitFor(() => {
			expect(
				screen.getByRole<HTMLInputElement>("checkbox", { name: "Reports" })
					.checked,
			).toBe(false);
			expect(
				screen.getByRole<HTMLButtonElement>("button", { name: "Accept" })
					.disabled,
			).toBe(true);
		});
	});

	it.each([
		["is unsigned", (p: URLSearchParams) => p.delete("sig")],
		[
			"has an unsigned redirect address",
			(p: URLSearchParams) => {
				const names = p.getAll("ba_param").filter((n) => n !== "redirect_uri");
				p.delete("ba_param");
				for (const name of names) p.append("ba_param", name);
			},
		],
		["repeats the client", (p: URLSearchParams) => p.append("client_id", "x")],
		[
			"has no usable redirect address",
			(p: URLSearchParams) => p.set("redirect_uri", "not a url"),
		],
	])("offers no decision when the request %s", async (_, tamper) => {
		serveConsent("https://client.example/about");
		const params = new URLSearchParams(authorizationSearch());
		tamper(params);
		visitConsent(params.toString());

		expect((await screen.findByRole("alert")).textContent).toContain(
			"Start again from your MCP client",
		);
		expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
		expect(fetchMock).not.toHaveBeenCalledWith(
			expect.stringContaining("/oauth2/public-client"),
			expect.anything(),
		);
	});

	it("offers neither decision without a pending authorization request", async () => {
		visitConsent("");

		expect((await screen.findByRole("alert")).textContent).toContain(
			"Start again from your MCP client",
		);
		expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Deny" })).toBeNull();
	});

	it("waits for connection details before offering consent and reports a load failure", async () => {
		const connections = Promise.withResolvers<Response>();
		fetchMock.mockImplementation(async (url: string) =>
			url === "/api/connections"
				? connections.promise
				: Response.json({ client_name: "Database assistant" }),
		);
		visitConsent();

		expect((await screen.findByRole("status")).textContent).toBe(
			"Loading authorization details…",
		);
		expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
		connections.resolve(new Response(null, { status: 503 }));
		expect((await screen.findByRole("alert")).textContent).toContain(
			"Could not load authorization details.",
		);
		expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
	});

	it("keeps the request visible when the server rejects a decision", async () => {
		serveConsent(
			"https://client.example/about",
			Response.json({ error: "invalid_signature" }, { status: 400 }),
		);
		visitConsent();
		fireEvent.click(await screen.findByRole("button", { name: "Deny" }));

		expect((await screen.findByRole("alert")).textContent).toContain(
			"Could not submit your decision",
		);
		expect(screen.getByText("Reports")).toBeDefined();
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name: "Deny" }).disabled,
		).toBe(false);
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

	it("suggests charts for the table of the Data tab", async () => {
		serveData(() =>
			Response.json({
				columns: resultColumns,
				rows: [[1, "10"]],
				hasMore: false,
			}),
		);
		const serve = fetchMock.getMockImplementation();
		fetchMock.mockImplementation(async (url: string, options: RequestInit) =>
			url.endsWith("/charts/suggest")
				? Response.json({
						suggestions: [],
						result: {
							columns: resultColumns,
							rows: [],
							truncated: false,
							durationMs: 1,
						},
						refreshed: false,
						explanation: "The table has no rows to chart.",
					})
				: serve?.(url, options),
		);
		visit(path, { session: ada });
		fireEvent.click(await screen.findByRole("link", { name: "Data" }));
		await screen.findByRole("grid");
		fireEvent.click(screen.getByRole("button", { name: "Suggest charts" }));

		expect(
			await screen.findByText("The table has no rows to chart."),
		).toBeDefined();
		const [url, options] =
			fetchMock.mock.calls.find(([url]) => url.endsWith("/charts/suggest")) ??
			[];
		expect(url).toBe("/api/connections/reporting/charts/suggest");
		expect(JSON.parse(options.body)).toEqual({
			source: { type: "table", schema: "sales data", name: "items/2026" },
		});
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
		const router = visit(`${path}/data`, { session: ada });
		const originalGrid = await screen.findByRole("grid");
		fireEvent.keyDown(originalGrid, { key: "ArrowRight" });
		fireEvent.keyDown(originalGrid, { key: "Enter" });
		expect(screen.getByText("owner_id · Row 1")).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Filter by owner_id" }));
		expect((screen.getByLabelText("Column") as HTMLSelectElement).value).toBe(
			"owner_id",
		);
		fireEvent.change(screen.getByLabelText("Operator"), {
			target: { value: "like" },
		});
		const value = "literal % ' value";
		fireEvent.change(screen.getByLabelText("Value"), { target: { value } });
		fireEvent.click(screen.getByRole("button", { name: "Apply filter" }));
		await screen.findByRole("button", { name: /Edit filter: owner_id/ });
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		fireEvent.change(
			within(screen.getByRole("dialog")).getByLabelText("Operator"),
			{
				target: { value: "is-not-null" },
			},
		);
		fireEvent.click(screen.getByRole("button", { name: "Apply filter" }));
		await waitFor(() => expect(rowsRequests()).toHaveLength(3));
		expect(rowsRequests()[2]).toMatchObject({
			offset: 0,
			filters: [
				{ column: "owner_id", operator: "like", value },
				{ column: "id", operator: "is-not-null" },
			],
		});
		expect(await screen.findByRole("grid")).not.toBe(originalGrid);
		expect(screen.queryByText("owner_id · Row 1")).toBeNull();
		expect(router.state.location.search).toMatchObject({
			filters: rowsRequests()[2].filters,
		});

		const sortHeader = screen.getByRole("button", { name: "Sort by owner_id" });
		for (const direction of ["asc", "desc"]) {
			fireEvent.click(screen.getByRole("button", { name: "Sort by owner_id" }));
			await waitFor(() =>
				expect(router.state.location.search).toMatchObject({
					sort: { column: "owner_id", direction },
				}),
			);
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
		await waitFor(() =>
			expect(router.state.location.search).not.toHaveProperty("sort"),
		);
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

	it("offers to clear the filters when none of them matches a row", async () => {
		const filters = [{ column: "id", operator: "eq", value: 99 }];
		serveData(() =>
			Response.json({ columns: resultColumns, rows: [], hasMore: false }),
		);
		const router = visit(
			`${path}/data?filters=${encodeURIComponent(JSON.stringify(filters))}`,
			{ session: ada },
		);

		expect(await screen.findByText("No rows found.")).toBeDefined();
		expect(
			screen.getByText("No row matches the current filters."),
		).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await waitFor(() =>
			expect(router.state.location.search).not.toHaveProperty("filters"),
		);
		expect(rowsRequests().at(-1)?.filters).toEqual([]);
	});

	it("shows an empty table without a clear action when no filter is set", async () => {
		serveData(() =>
			Response.json({ columns: resultColumns, rows: [], hasMore: false }),
		);
		visit(`${path}/data`, { session: ada });

		expect(
			await screen.findByText("This table has no rows yet."),
		).toBeDefined();
		expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
	});

	it("keeps the sort and filter controls usable after a query returns no rows", async () => {
		serveData(() =>
			Response.json({ columns: resultColumns, rows: [], hasMore: false }),
		);
		const router = visit(`${path}/data`, { session: ada });
		await screen.findByText("No rows found.");

		const sort = screen.getByRole("button", { name: "Sort by owner_id" });
		sort.focus();
		fireEvent.click(sort);
		await waitFor(() =>
			expect(router.state.location.search).toMatchObject({
				sort: { column: "owner_id", direction: "asc" },
			}),
		);
		expect(document.activeElement).toBe(sort);
		fireEvent.click(screen.getByRole("button", { name: "Filter by owner_id" }));
		expect(screen.getByRole("dialog")).toBeDefined();
	});

	it("restores filter chips from the URL and lets a keyboard user edit and remove them", async () => {
		const filters = [{ column: "id", operator: "eq", value: 1 }];
		const sort = { column: "owner_id", direction: "desc" };
		serveData(() =>
			Response.json({
				columns: resultColumns,
				rows: [[1, "10"]],
				hasMore: false,
			}),
		);
		const router = visit(
			`${path}/data?filters=${encodeURIComponent(JSON.stringify(filters))}&sort=${encodeURIComponent(JSON.stringify(sort))}`,
			{ session: ada },
		);
		await screen.findByRole("grid");
		expect(rowsRequests()[0]).toMatchObject({
			filters,
			orderBy: [sort, { column: "id", direction: "asc" }],
		});
		const edit = screen.getByRole("button", {
			name: "Edit filter: id · Equals · 1",
		});
		edit.focus();
		fireEvent.click(edit);
		const dialog = screen.getByRole("dialog", { name: "Edit filter" });
		expect(dialog.contains(document.activeElement)).toBe(true);
		fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
		await waitFor(() => expect(document.activeElement).toBe(edit));

		fireEvent.click(edit);
		fireEvent.change(screen.getByLabelText("Value"), {
			target: { value: "2" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Apply filter" }));
		const remove = await screen.findByRole("button", {
			name: "Remove filter: id · Equals · 2",
		});
		expect(rowsRequests().at(-1)?.filters).toEqual([
			{ column: "id", operator: "eq", value: "2" },
		]);
		fireEvent.click(remove);
		await waitFor(() =>
			expect(router.state.location.search).not.toHaveProperty("filters"),
		);
		expect(rowsRequests().at(-1)?.filters).toEqual([]);
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "Add filter" }),
		);
	});

	it("opens a foreign key as a link to the referenced table filtered by its value", async () => {
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
		serveData(() =>
			Response.json({
				columns: resultColumns,
				rows: [[1, "10"]],
				hasMore: false,
			}),
		);
		visit(`${path}/data`, { session: ada });
		const grid = await screen.findByRole("grid");
		const reference = within(grid).getByRole("link", { name: "10" });
		const href = new URL(
			reference.getAttribute("href") ?? "",
			window.location.origin,
		);
		expect(href.pathname).toBe(`${referencedPath}/data`);
		expect(JSON.parse(href.searchParams.get("filters") ?? "")).toEqual([
			{ column: "id", operator: "eq", value: "10" },
		]);
		fireEvent.click(reference);
		await waitFor(() =>
			expect(rowsRequests().at(-1)).toMatchObject({
				schema: "account data",
				table: "owners",
				offset: 0,
				filters: [{ column: "id", operator: "eq", value: "10" }],
			}),
		);
	});

	it("inspects a row in a side panel, filters by its value and returns focus to the grid on close", async () => {
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
		serveData(() =>
			Response.json({
				columns: resultColumns,
				rows: [[1, "10"]],
				hasMore: false,
			}),
		);
		const router = visit(`${path}/data`, { session: ada });
		const grid = await screen.findByRole("grid");
		fireEvent.click(screen.getByRole("button", { name: "Inspect row 1" }));
		const inspector = screen.getByRole("complementary", {
			name: "Row inspector",
		});
		expect(within(inspector).getByText("Row 1")).toBeDefined();
		fireEvent.click(
			within(inspector).getByRole("button", { name: "Filter by this value" }),
		);
		const filter = [{ column: "id", operator: "eq", value: 1 }];
		await waitFor(() =>
			expect(router.state.location.search).toMatchObject({ filters: filter }),
		);
		await waitFor(() => expect(rowsRequests().at(-1)?.filters).toEqual(filter));
		expect(
			screen.queryByRole("complementary", { name: "Row inspector" }),
		).toBeNull();

		fireEvent.keyDown(await screen.findByRole("grid"), { key: "Enter" });
		fireEvent.click(
			within(
				screen.getByRole("complementary", { name: "Row inspector" }),
			).getByRole("button", { name: "Close row inspector" }),
		);
		expect(
			screen.queryByRole("complementary", { name: "Row inspector" }),
		).toBeNull();
		expect(document.activeElement).toBe(screen.getByRole("grid"));
		expect(grid.isConnected).toBe(false);
	});

	it("keeps paging in the mobile view and inspects a row in a keyboard-dismissable sheet", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(width < 48rem)",
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
		}));
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText },
		});
		onTestFinished(() => {
			Reflect.deleteProperty(navigator, "clipboard");
		});
		const page = vi
			.fn()
			.mockReturnValueOnce(
				Response.json({
					columns: resultColumns,
					rows: Array.from({ length: 100 }, (_, index) => [index + 1, "10"]),
					hasMore: true,
				}),
			)
			.mockReturnValueOnce(
				Response.json({
					columns: resultColumns,
					rows: [[101, null]],
					hasMore: false,
				}),
			);
		serveData(page);
		visit(`${path}/data`, { session: ada });
		const grid = await screen.findByRole("grid");
		const data = within(screen.getByRole("region", { name: "Table data" }));
		expect(data.getByText("100 rows loaded · About 1,200 rows")).toBeDefined();
		fireEvent.click(data.getByRole("button", { name: "Load more" }));
		expect(
			await data.findByText("101 rows loaded · About 1,200 rows"),
		).toBeDefined();
		expect(rowsRequests().map(({ offset }) => offset)).toEqual([0, 100]);

		grid.focus();
		fireEvent.keyDown(grid, { key: "ArrowRight" });
		fireEvent.keyDown(grid, { key: "Enter" });
		const inspector = screen.getByRole("dialog", { name: "Row 1" });
		expect(within(inspector).getByText("bigint")).toBeDefined();
		expect(
			within(inspector).getByRole("link", { name: "account data.owners" }),
		).toBeDefined();
		fireEvent.click(
			within(inspector).getByRole("button", { name: "Copy JSON" }),
		);
		expect(writeText).toHaveBeenLastCalledWith(
			JSON.stringify({ id: 1, owner_id: "10" }, null, 2),
		);
		fireEvent.click(
			within(inspector).getByRole("button", { name: "Copy cell" }),
		);
		expect(writeText).toHaveBeenLastCalledWith("10");
		fireEvent.keyDown(document.activeElement ?? inspector, { key: "Escape" });
		await waitFor(() => expect(document.activeElement).toBe(grid));
		expect(screen.queryByRole("dialog")).toBeNull();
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
		const filters = primaryKey
			.slice(0, 16)
			.map((column) => ({ column, operator: "eq", value: "" }));
		visit(
			`${path}/data?filters=${encodeURIComponent(JSON.stringify(filters))}`,
			{ session: ada },
		);
		const addFilter = await screen.findByRole("button", { name: "Add filter" });
		expect(addFilter.getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(addFilter);
		expect(screen.queryByRole("dialog")).toBeNull();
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

	it.each(["click", "Enter"])(
		"opens Data with %s, reuses loaded columns, and follows a cross-schema FK",
		async (action) => {
			fetchMock.mockImplementation(async (url: string) => {
				if (url === "/api/connections/reporting")
					return Response.json({ name: "Reporting" });
				if (url.endsWith("/structure")) {
					return Response.json({
						schemas: [
							{
								name: "sales data",
								tables: [
									{
										name: detail.name,
										kind: detail.kind,
										estimatedRows: detail.estimatedRows,
									},
								],
							},
						],
					});
				}
				if (url.endsWith("/rows"))
					return Response.json({
						columns: resultColumns,
						rows: [],
						hasMore: false,
					});
				if (url === `/api${referencedPath}`) {
					return Response.json({
						...detail,
						name: "owners",
						kind: "view",
						estimatedRows: null,
						columns: [],
						primaryKey: [],
						indexes: [],
						foreignKeys: [],
					} satisfies Table);
				}
				return Response.json(detail);
			});
			const router = visit("/connections/reporting", { session: ada });

			const schema = await screen.findByRole("treeitem", {
				name: "sales data",
			});
			schema.focus();
			fireEvent.keyDown(schema, { key: "ArrowRight" });
			fireEvent.keyDown(schema, { key: "ArrowRight" });
			const item = screen.getByRole("treeitem", { name: detail.name });
			expect(document.activeElement).toBe(item);
			fireEvent.keyDown(item, { key: "ArrowRight" });
			await screen.findByRole("treeitem", { name: "owner_id" });
			if (action === "click")
				fireEvent.click(within(item).getByRole("link", { name: detail.name }));
			else fireEvent.keyDown(item, { key: "Enter" });

			expect(
				await screen.findByRole("heading", { name: "sales data.items/2026" }),
			).toBeDefined();
			expect(router.state.location.publicHref).toBe(`${path}/data`);
			expect(item.getAttribute("aria-current")).toBe("true");
			const structure = screen.getByRole("link", { name: "Structure" });
			expect(structure.getAttribute("href")).toBe(path);
			fireEvent.click(structure);
			await screen.findByRole("table", { name: "Columns" });
			expect(router.state.location.publicHref).toBe(path);
			expect(item.getAttribute("aria-current")).toBe("true");
			expect(
				screen
					.getByRole("link", { name: "Structure" })
					.getAttribute("aria-current"),
			).toBe("page");
			expect(
				fetchMock.mock.calls
					.map(([url]) => url)
					.filter(
						(url) => url.endsWith("/structure") || url.includes("/tables/"),
					),
			).toEqual([
				"/api/connections/reporting/structure",
				"/api/connections/reporting/tables/sales%20data/items%2F2026",
			]);
			expect(
				within(screen.getByRole("main")).getByText("About 1,200 rows"),
			).toBeDefined();
			const columns = within(screen.getByRole("table", { name: "Columns" }));
			expect(
				columns
					.getByRole("columnheader", { name: "Type" })
					.getAttribute("scope"),
			).toBe("col");
			expect(
				columns.getByRole("rowheader", { name: "id" }).getAttribute("scope"),
			).toBe("row");
			const id = within(columns.getByRole("row", { name: /^id / }));
			for (const name of [
				"integer",
				"Not nullable",
				"No default",
				"Primary key",
			]) {
				expect(id.getByRole("cell", { name })).toBeDefined();
			}
			const owner = within(columns.getByRole("row", { name: /^owner_id / }));
			for (const name of ["bigint", "Nullable", "42", "Foreign key"]) {
				expect(owner.getByRole("cell", { name })).toBeDefined();
			}
			const indexes = within(screen.getByRole("table", { name: "Indexes" }));
			expect(
				indexes.getByRole("row", { name: /by_owner owner_id, id Unique/ }),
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
			expect(screen.getByText("View")).toBeDefined();
			expect(fetchMock).toHaveBeenLastCalledWith(
				`/api${referencedPath}`,
				expect.objectContaining({ method: "GET" }),
			);
			expect(screen.getByText("No columns found.")).toBeDefined();
			expect(screen.getByText("No indexes found.")).toBeDefined();
			expect(screen.getByText("No foreign keys found.")).toBeDefined();
		},
	);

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

	it.each([
		["%2F%3Ftab%3Drecent", { tab: "recent" }],
		["https%3A%2F%2Fexternal.example", {}],
	])(
		"uses a safe return path after regular sign-in (%s)",
		async (redirect, search) => {
			fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
				const url = input instanceof Request ? input.url : String(input);
				const body = url.includes("/sign-in/")
					? { redirect: false, token: "session-token", user: ada.user }
					: { session: { userId: "ada" }, user: ada.user };
				return Response.json(body);
			});
			const router = visit(`/login?redirect=${redirect}`);

			await screen.findByRole("heading", { name: "Sign in to DBVision" });
			signIn("ada@example.com", "correct horse");

			expect(
				await screen.findByText("Signed in as ada@example.com"),
			).toBeDefined();
			expect(router.state.location.pathname).toBe("/");
			expect(router.state.location.search).toEqual(search);
		},
	);

	it("follows the authorization continuation returned by Better Auth after sign-in", async () => {
		const search = authorizationSearch();
		const path = `/login?${search}&redirect=%2Fconnections`;
		// A fragment lets jsdom observe the library's document navigation.
		serverAnswers(200, { redirect: true, url: "#oauth-continuation" });
		const router = visit(path, { browser: true });

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		signIn("ada@example.com", "correct horse");

		await waitFor(() =>
			expect(window.location.hash).toBe("#oauth-continuation"),
		);
		expect(router.state.location.pathname).toBe("/login");
		expect(authPostBody("/api/auth/sign-in/email")).toEqual({
			email: "ada@example.com",
			password: "correct horse",
			oauth_query: search,
		});
	});

	it("tells the user when the signed authorization request expired", async () => {
		serverAnswers(400, { error: "invalid_signature" });
		const router = visit(`/login?${authorizationSearch()}`, { browser: true });

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		signIn("ada@example.com", "correct horse");

		expect((await screen.findByRole("alert")).textContent).toBe(
			"This authorization request expired. Start again from your MCP client.",
		);
		expect(router.state.location.pathname).toBe("/login");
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
	it("forgets only the signing-out user's tabs if the cached session changes", async () => {
		const mine = tabStorageKey("ada", "reporting");
		const theirs = tabStorageKey("grace", "reporting");
		localStorage.setItem(mine, "[]");
		localStorage.setItem(theirs, "[]");
		onTestFinished(() => localStorage.clear());
		const signOutResponse = Promise.withResolvers<Response>();
		fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
			(input instanceof Request ? input.url : String(input)).includes(
				"sign-out",
			)
				? signOutResponse.promise
				: Response.json(null),
		);
		const router = visit("/", { session: ada, connections: [reporting] });

		fireEvent.keyDown(await screen.findByRole("button", { name: "Account" }), {
			key: "Enter",
		});
		fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
		router.options.context.queryClient.setQueryData(sessionQuery.queryKey, {
			...ada,
			user: { ...ada.user, id: "grace" },
		} as Session);
		signOutResponse.resolve(Response.json({ success: true }));

		await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
		expect(localStorage.getItem(mine)).toBeNull();
		expect(localStorage.getItem(theirs)).not.toBeNull();
	});

	it("tells the user when it failed and keeps them on the page", async () => {
		serverAnswers(500);
		const router = visit("/", { session: ada, connections: [reporting] });

		fireEvent.keyDown(await screen.findByRole("button", { name: "Account" }), {
			key: "Enter",
		});
		fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));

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
