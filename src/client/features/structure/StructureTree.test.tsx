import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StructureTree } from "./StructureTree.tsx";

const base = "/api/connections/reporting";
const summary = {
	schemas: [
		{
			name: "sales data",
			tables: [
				{ name: "items/2026", kind: "base table", estimatedRows: 1200 },
				{ name: "Monthly totals", kind: "view", estimatedRows: null },
			],
		},
		{ name: "archive", tables: [] },
	],
};
const columns = {
	columns: [{ name: "item_id", type: "integer" }],
	primaryKey: ["item_id"],
	foreignKeys: [{ columns: ["item_id"] }],
};
const driverError = () =>
	Response.json(
		{ error: { code: "timeout", message: "private engine diagnostic" } },
		{ status: 504 },
	);

async function renderTree(connectionId = "reporting") {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const rootRoute = createRootRoute({
		component: () => (
			<QueryClientProvider client={client}>
				<StructureTree userId="ada" connectionId={connectionId} />
			</QueryClientProvider>
		),
	});
	const tableRoute = createRoute({
		getParentRoute: () => rootRoute,
		path: "/connections/$connectionId/tables/$schema/$table/data",
	});
	const router = createRouter({
		routeTree: rootRoute.addChildren([tableRoute]),
		history: createMemoryHistory(),
	});
	await router.load();
	render(<RouterProvider router={router} />);
	return router;
}

function item(name: string) {
	return within(screen.getByRole("tree", { name: "Structure" })).getByRole(
		"treeitem",
		{ name },
	);
}

function press(key: string) {
	fireEvent.keyDown(document.activeElement ?? document.body, { key });
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	vi.unstubAllGlobals();
});

it("uses the tree keys to traverse levels and fetches columns on expansion", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(Response.json(summary))
		.mockResolvedValueOnce(Response.json(columns));
	vi.stubGlobal("fetch", fetch);
	await renderTree();

	await screen.findByRole("tree");
	const schema = item("sales data");
	expect(schema.tabIndex).toBe(0);
	expect(schema.getAttribute("aria-level")).toBe("1");
	expect(schema.getAttribute("aria-expanded")).toBe("false");
	expect(screen.queryByRole("treeitem", { name: "items/2026" })).toBeNull();

	schema.focus();
	press("End");
	expect(document.activeElement).toBe(item("archive"));
	press("Home");
	expect(document.activeElement).toBe(schema);
	press("ArrowRight");
	expect(schema.getAttribute("aria-expanded")).toBe("true");
	expect(fetch).toHaveBeenCalledTimes(1);
	press("ArrowRight");
	const table = item("items/2026");
	expect(document.activeElement).toBe(table);
	expect(table.tabIndex).toBe(0);
	expect(schema.tabIndex).toBe(-1);
	expect(table.getAttribute("aria-level")).toBe("2");
	press("ArrowDown");
	expect(document.activeElement).toBe(item("Monthly totals"));
	expect(
		screen.getByRole("treeitem", {
			name: "Monthly totals",
			description: "View",
		}),
	).toBeDefined();
	press("ArrowUp");
	expect(document.activeElement).toBe(table);

	const link = within(table).getByRole("link", { name: "items/2026" });
	const activate = vi.fn((event: Event) => event.preventDefault());
	link.addEventListener("click", activate);
	expect(link.getAttribute("href")).toBe(
		"/connections/reporting/tables/sales%20data/items%2F2026/data",
	);
	press("Enter");
	expect(activate).toHaveBeenCalledOnce();
	expect(fetch).toHaveBeenCalledTimes(1);

	press("ArrowRight");
	const column = await screen.findByRole("treeitem", { name: "item_id" });
	expect(column.getAttribute("aria-level")).toBe("3");
	expect(column.hasAttribute("aria-expanded")).toBe(false);
	expect(fetch).toHaveBeenLastCalledWith(
		`${base}/tables/sales%20data/items%2F2026`,
		expect.objectContaining({ method: "GET" }),
	);
	press("ArrowRight");
	expect(document.activeElement).toBe(column);
	press("ArrowLeft");
	expect(document.activeElement).toBe(table);
	press("ArrowLeft");
	expect(table.getAttribute("aria-expanded")).toBe("false");
	press("ArrowRight");
	expect(
		await screen.findByRole("treeitem", { name: "item_id" }),
	).toBeDefined();
	expect(fetch).toHaveBeenCalledTimes(2);
	press("ArrowLeft");
	press("ArrowLeft");
	expect(document.activeElement).toBe(schema);
	press("ArrowLeft");
	expect(schema.getAttribute("aria-expanded")).toBe("false");
});

it("filters by schema or table name, retaining matching tables' parents, and clears on Escape", async () => {
	const fetch = vi.fn().mockResolvedValue(Response.json(summary));
	vi.stubGlobal("fetch", fetch);
	await renderTree();
	await screen.findByRole("tree");

	const search = screen.getByRole("searchbox", { name: "Search structure" });
	fireEvent.change(search, { target: { value: "ToTaL" } });
	expect(item("sales data").getAttribute("aria-expanded")).toBe("true");
	expect(item("Monthly totals")).toBeDefined();
	expect(screen.queryByRole("treeitem", { name: "items/2026" })).toBeNull();
	expect(screen.queryByRole("treeitem", { name: "archive" })).toBeNull();
	expect(fetch).toHaveBeenCalledTimes(1);

	fireEvent.change(search, { target: { value: "unknown" } });
	expect(screen.getByRole("status").textContent).toBe(
		"No matching schemas or tables.",
	);
	fireEvent.change(search, { target: { value: "ARCH" } });
	expect(item("archive")).toBeDefined();
	expect(screen.queryByRole("treeitem", { name: "sales data" })).toBeNull();
	fireEvent.keyDown(search, { key: "Escape" });
	expect(item("sales data").getAttribute("aria-expanded")).toBe("false");
});

it("refreshes the catalog and any open table after posting the refresh", async () => {
	const fetch = vi
		.fn(async (_url: string, _init: RequestInit) => Response.json(summary))
		.mockResolvedValueOnce(Response.json(summary))
		.mockResolvedValueOnce(Response.json(columns))
		.mockResolvedValueOnce(new Response(null, { status: 204 }))
		.mockImplementation(async (url) =>
			Response.json(
				url.endsWith("/structure")
					? summary
					: { ...columns, columns: [{ name: "replacement", type: "integer" }] },
			),
		);
	vi.stubGlobal("fetch", fetch);
	await renderTree();
	await screen.findByRole("tree");
	fireEvent.click(within(item("sales data")).getByText("sales data"));
	const table = item("items/2026");
	table.focus();
	press("ArrowRight");
	await screen.findByRole("treeitem", { name: "item_id" });

	fireEvent.click(screen.getByRole("button", { name: "Refresh structure" }));

	expect(
		await screen.findByRole("treeitem", { name: "replacement" }),
	).toBeDefined();
	expect(
		fetch.mock.calls.slice(2).map(([url, init]) => [url, init.method]),
	).toEqual([
		[`${base}/structure/refresh`, "POST"],
		expect.any(Array),
		expect.any(Array),
	]);
	expect(fetch.mock.calls.slice(3).map(([url]) => url)).toEqual(
		expect.arrayContaining([
			`${base}/structure`,
			`${base}/tables/sales%20data/items%2F2026`,
		]),
	);
});

it("announces loading and shows only a public driver error code", async () => {
	let respond = (_response: Response) => {};
	vi.stubGlobal(
		"fetch",
		vi.fn().mockReturnValue(
			new Promise<Response>((resolve) => {
				respond = resolve;
			}),
		),
	);
	await renderTree();

	expect(screen.getByRole("status").textContent).toBe("Loading structure…");
	respond(driverError());
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not load structure. (timeout)",
	);
	expect(screen.queryByText("private engine diagnostic")).toBeNull();
});

it("reports a table error locally and retries after reopening the table", async () => {
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(Response.json(summary))
		.mockResolvedValueOnce(driverError())
		.mockResolvedValueOnce(Response.json(columns));
	vi.stubGlobal("fetch", fetch);
	await renderTree();
	await screen.findByRole("tree");
	item("sales data").focus();
	press("Enter");
	press("ArrowRight");
	press("ArrowRight");
	expect(screen.getByRole("status").textContent).toBe("Loading columns…");
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not load columns. (timeout)",
	);
	expect(item("Monthly totals")).toBeDefined();
	press("ArrowLeft");
	press("ArrowRight");
	expect(
		await screen.findByRole("treeitem", { name: "item_id" }),
	).toBeDefined();
});

it("keeps the catalog visible if refresh fails and ignores unrecognized codes", async () => {
	vi.stubGlobal(
		"fetch",
		vi
			.fn()
			.mockResolvedValueOnce(Response.json(summary))
			.mockResolvedValueOnce(
				Response.json(
					{ error: { code: "private diagnostic" } },
					{ status: 500 },
				),
			),
	);
	await renderTree();
	await screen.findByRole("tree");
	fireEvent.click(screen.getByRole("button", { name: "Refresh structure" }));
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not refresh structure.",
	);
	expect(item("sales data")).toBeDefined();
});

it("announces an empty catalog", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn().mockResolvedValue(Response.json({ schemas: [] })),
	);
	await renderTree();

	expect(await screen.findByText("No schemas found.")).toBeDefined();
	expect(screen.queryByRole("tree")).toBeNull();
});

it.each(["click", "Enter"])(
	"opens Data with %s and marks the current item",
	async (action) => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockImplementation(async () => Response.json(summary)),
		);
		const router = await renderTree();
		await screen.findByRole("tree");
		fireEvent.click(
			within(item("sales data")).getByRole("button", {
				name: "Expand sales data",
			}),
		);
		const table = item("items/2026");
		expect(table.getAttribute("aria-current")).toBeNull();
		expect(
			screen.getByRole("treeitem", {
				name: "items/2026",
				description: "About 1,200 rows",
			}),
		).toBe(table);

		if (action === "click")
			fireEvent.click(within(table).getByRole("link", { name: "items/2026" }));
		else {
			table.focus();
			press("Enter");
		}

		await waitFor(() => {
			expect(router.state.location.publicHref).toBe(
				"/connections/reporting/tables/sales%20data/items%2F2026/data",
			);
			expect(table.getAttribute("aria-current")).toBe("true");
		});
	},
);

it("restores schema and table expansion for the same connection only", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) =>
			Response.json(url.endsWith("/structure") ? summary : columns),
		),
	);
	await renderTree();
	await screen.findByRole("tree");
	fireEvent.click(
		within(item("sales data")).getByRole("button", {
			name: "Expand sales data",
		}),
	);
	fireEvent.click(
		within(item("items/2026")).getByRole("button", {
			name: "Expand items/2026",
		}),
	);
	expect(
		await screen.findByRole("treeitem", {
			name: "item_id",
			description: /Primary key.*Foreign key.*integer/,
		}),
	).toBeDefined();
	cleanup();

	await renderTree("archive");
	await screen.findByRole("tree");
	expect(item("sales data").getAttribute("aria-expanded")).toBe("false");
	cleanup();

	await renderTree();
	expect(
		await screen.findByRole("treeitem", { name: "item_id" }),
	).toBeDefined();
	expect(item("sales data").getAttribute("aria-expanded")).toBe("true");
	expect(item("items/2026").getAttribute("aria-expanded")).toBe("true");
});
