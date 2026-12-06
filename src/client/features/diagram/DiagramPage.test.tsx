import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App, createAppRouter } from "../../router.tsx";
import type { Session } from "../auth/index.ts";
import { sessionQuery } from "../auth/index.ts";
import { layoutDiagram } from "./layout.ts";

const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});

vi.mock("./layout.ts", () => ({ layoutDiagram: vi.fn() }));

beforeEach(() => {
	vi.stubGlobal("scrollTo", vi.fn());
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	cleanup();
	vi.resetAllMocks();
});

const table = {
	schema: "sales",
	name: "items/2026",
	kind: "base table",
	columns: [
		{ name: "<b>parent</b>", type: "integer", primaryKey: true },
		{ name: "region", type: "integer", primaryKey: false },
	],
};
const target = { ...table, schema: "account data" };
const from = {
	schema: table.schema,
	table: table.name,
	columns: ["<b>parent</b>", "region"],
};
const relations = [
	{ name: "owner_fk", from, to: { ...from, schema: target.schema } },
	{
		name: "parent_fk",
		from: { ...from, columns: ["region"] },
		to: { ...from, columns: ["region"] },
	},
];

function visit() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	client.setQueryData(sessionQuery.queryKey, {
		user: { id: "ada" },
	} as Session);
	const router = createAppRouter(
		client,
		createMemoryHistory({ initialEntries: ["/connections/reporting"] }),
	);
	render(<App queryClient={client} router={router} />);
	return router;
}

function server(
	diagram: (url: string) => Response | Promise<Response>,
	count = 1,
	single = false,
) {
	fetchMock.mockImplementation(async (url: string) => {
		if (url.endsWith("/structure")) {
			return Response.json({
				schemas: [
					{
						name: table.schema,
						tables: Array.from({ length: count }, (_, index) => ({
							name: index ? `items-${index}` : table.name,
							kind: table.kind,
						})),
					},
					...(single
						? []
						: [
								{ name: target.schema, tables: [target] },
								{ name: "empty", tables: [] },
							]),
				],
			});
		}
		if (url.includes("/diagram")) return diagram(url);
		return new Response(null, { status: 404 });
	});
}

async function openDiagram() {
	fireEvent.click(await screen.findByRole("link", { name: "Diagram" }));
	const region = await screen.findByRole("region", { name: "Diagram" });
	expect(screen.getByRole("main").contains(region)).toBe(true);
	return within(region);
}

it("lays out composite, self and cross-schema foreign keys and links a table to its page", async () => {
	server(() => Response.json({ tables: [table, target], relations }));
	vi.mocked(layoutDiagram).mockImplementation(async (graph) => ({
		...graph,
		children: graph.children?.map((node, index) => ({
			...node,
			x: index * 400,
			y: 0,
		})),
		edges: graph.edges?.map((edge) => ({
			...edge,
			sections: [
				{
					id: edge.id,
					startPoint: { x: 200, y: 50 },
					endPoint: { x: 400, y: 50 },
				},
			],
		})),
	}));
	const router = visit();
	const main = await openDiagram();
	const canvas = within(
		await main.findByRole("application", { name: "Relationship diagram" }),
	);
	const nodeLink = await canvas.findByRole("link", {
		name: /sales\.items\/2026/,
	});
	// Only the node header is the link; the columns are a list beside it.
	expect(nodeLink.textContent).toBe("sales.items/2026");
	const columns = canvas.getByRole("list", {
		name: "Columns of sales.items/2026",
	});
	expect(within(columns).getByText("<b>parent</b>").tagName).not.toBe("B");
	expect(within(columns).getAllByText("integer")).toHaveLength(2);
	expect(within(columns).getAllByTitle("integer")).toHaveLength(2);
	expect(within(columns).getByTitle("Primary key").textContent).toBe("PK");
	expect(canvas.getByRole("button", { name: /zoom in/i })).toBeDefined();
	expect(canvas.getAllByLabelText("Foreign key")).toHaveLength(3);

	const [graph] = vi.mocked(layoutDiagram).mock.calls[0] ?? [];
	expect(graph?.children).toHaveLength(2);
	expect(graph?.edges).toHaveLength(3);
	const ports = graph?.children?.map(
		(node) => new Set(node.ports?.map(({ id }) => id)),
	);
	expect(
		graph?.edges?.map(({ sources, targets }) => [
			ports?.findIndex((ids) => ids.has(sources[0] ?? "")),
			ports?.findIndex((ids) => ids.has(targets[0] ?? "")),
		]),
	).toEqual([
		[0, 1],
		[0, 1],
		[0, 0],
	]);

	const relationsPanel = within(
		main.getByRole("complementary", { name: "Diagram details" }),
	);
	expect(
		relationsPanel.getByText("owner_fk").closest("li")?.textContent,
	).toContain("account data.items/2026");
	expect(
		relationsPanel.getByText("parent_fk").closest("li")?.textContent,
	).toContain("sales.items/2026");
	nodeLink.focus();
	expect(document.activeElement).toBe(nodeLink);
	fireEvent.click(nodeLink);
	await screen.findByRole("heading", { name: "sales.items/2026" });
	expect(router.state.location.pathname).toBe(
		"/connections/reporting/tables/sales/items%2F2026",
	);
});

it("asks users to filter before fetching an oversized diagram and syncs the filter with the URL", async () => {
	server(() => Response.json({ tables: [], relations: [] }), 101);
	const router = visit();
	const main = await openDiagram();
	expect(await main.findByText(/at most 100 tables/)).toBeDefined();
	expect(fetchMock.mock.calls.some(([url]) => url.includes("/diagram"))).toBe(
		false,
	);
	expect(layoutDiagram).not.toHaveBeenCalled();

	fireEvent.change(main.getByRole("combobox", { name: "Schema" }), {
		target: {
			value: main.getByRole<HTMLOptionElement>("option", {
				name: target.schema,
			}).value,
		},
	});
	expect(await main.findByText("No tables found.")).toBeDefined();
	expect(main.queryByRole("button", { name: "Relations" })).toBeNull();
	expect(router.state.location.search).toEqual({ schema: target.schema });
	fireEvent.click(main.getByRole("button", { name: "Show all schemas" }));
	await vi.waitFor(() =>
		expect(router.state.location.search).toEqual({ schema: undefined }),
	);
	expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
		"/api/connections/reporting/diagram?schema=account+data",
	);
});

it("announces loading and shows only a local error label with the driver code", async () => {
	let respond: (response: Response) => void = () => {};
	server(
		() =>
			new Promise<Response>((resolve) => {
				respond = resolve;
			}),
	);
	visit();
	const main = await openDiagram();
	expect(await main.findByText("Loading diagram…")).toBeDefined();
	respond(
		Response.json(
			{ error: { code: "timeout", message: "raw engine secret" } },
			{ status: 503 },
		),
	);
	expect((await main.findByRole("alert")).textContent).toContain(
		"Could not load diagram. (timeout)",
	);
	expect(main.queryByText(/raw engine secret/)).toBeNull();
});

it("keeps the relation list available when layout fails", async () => {
	server(() => Response.json({ tables: [table, target], relations }));
	vi.mocked(layoutDiagram).mockRejectedValue(new Error("worker detail"));
	visit();
	const main = await openDiagram();
	expect((await main.findByRole("alert")).textContent).toContain(
		"Could not arrange the diagram.",
	);
	expect(main.queryByText("worker detail")).toBeNull();
	expect(main.getByText("owner_fk")).toBeDefined();
});

it("cancels the pending layout when the filter changes and when the page unmounts", async () => {
	server(() => Response.json({ tables: [table], relations: [] }));
	vi.mocked(layoutDiagram).mockReturnValue(new Promise(() => {}));
	visit();
	const main = await openDiagram();
	await main.findByText("Arranging tables…");
	const [, first] = vi.mocked(layoutDiagram).mock.calls[0] ?? [];
	expect(first?.aborted).toBe(false);

	fireEvent.change(main.getByRole("combobox", { name: "Schema" }), {
		target: {
			value: main.getByRole<HTMLOptionElement>("option", { name: "sales" })
				.value,
		},
	});
	await vi.waitFor(() => expect(first?.aborted).toBe(true));
	await vi.waitFor(() => expect(layoutDiagram).toHaveBeenCalledTimes(2));
	const [, second] = vi.mocked(layoutDiagram).mock.calls[1] ?? [];
	expect(second?.aborted).toBe(false);

	cleanup();
	expect(second?.aborted).toBe(true);
});

it("lists every table and relation in the side panel and toggles it", async () => {
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
	server(() => Response.json({ tables: [table, target], relations }));
	vi.mocked(layoutDiagram).mockReturnValue(new Promise(() => {}));
	visit();
	const main = await openDiagram();
	const toggle = await main.findByRole("button", { name: "Relations" });
	expect(toggle.getAttribute("aria-expanded")).toBe("false");
	expect(
		main.queryByRole("complementary", { name: "Diagram details" }),
	).toBeNull();
	fireEvent.click(toggle);
	const panel = within(
		await main.findByRole("complementary", { name: "Diagram details" }),
	);
	expect(
		document.getElementById(toggle.getAttribute("aria-controls") ?? ""),
	).toBe(main.getByRole("complementary", { name: "Diagram details" }));
	expect(
		panel.getByRole("heading", { name: "Foreign key relations (2)" }),
	).toBeDefined();
	expect(panel.getByRole("heading", { name: "Tables (2)" })).toBeDefined();
	const tables = within(
		panel.getByRole("heading", { name: "Tables (2)" })
			.parentElement as HTMLElement,
	);
	expect(tables.getAllByRole("link").map((link) => link.textContent)).toEqual([
		"sales.items/2026",
		"account data.items/2026",
	]);
	expect(main.getByText("2 tables · 2 relations")).toBeDefined();

	expect(toggle.getAttribute("aria-expanded")).toBe("true");
	fireEvent.click(toggle);
	expect(toggle.getAttribute("aria-expanded")).toBe("false");
	expect(
		main.queryByRole("complementary", { name: "Diagram details" }),
	).toBeNull();
	fireEvent.click(toggle);
	expect(
		main.getByRole("complementary", { name: "Diagram details" }),
	).toBeDefined();
});

it("follows the dark theme on the canvas", async () => {
	localStorage.setItem("dbvision.theme", "dark");
	try {
		server(() => Response.json({ tables: [table, target], relations }));
		vi.mocked(layoutDiagram).mockImplementation(async (graph) => ({
			...graph,
			children: graph.children?.map((node) => ({ ...node, x: 0, y: 0 })),
			edges: [],
		}));
		visit();
		const main = await openDiagram();
		const canvas = await main.findByRole("application", {
			name: "Relationship diagram",
		});
		expect(canvas.classList.contains("dark")).toBe(true);
	} finally {
		localStorage.removeItem("dbvision.theme");
	}
});

it("hides the schema filter when there is a single schema", async () => {
	server(() => Response.json({ tables: [table], relations: [] }), 1, true);
	vi.mocked(layoutDiagram).mockReturnValue(new Promise(() => {}));
	visit();
	const main = await openDiagram();
	await main.findByText("Arranging tables…");
	expect(main.queryByRole("combobox", { name: "Schema" })).toBeNull();
});

it("keeps the filter for an unknown schema so the user can leave it", async () => {
	server(() => Response.json({ tables: [], relations: [] }), 1, true);
	const router = visit();
	await router.navigate({
		to: "/connections/$connectionId/diagram",
		params: { connectionId: "reporting" },
		search: { schema: "gone" },
	});
	const main = within(await screen.findByRole("region", { name: "Diagram" }));
	expect(await main.findByText(/Schema not found/)).toBeDefined();
	expect(main.getByRole("combobox", { name: "Schema" })).toBeDefined();
});
