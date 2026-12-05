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
					{ name: target.schema, tables: [target] },
					{ name: "empty", tables: [] },
				],
			});
		}
		if (url.includes("/diagram")) return diagram(url);
		return new Response(null, { status: 404 });
	});
}

async function openDiagram() {
	fireEvent.click(await screen.findByRole("link", { name: "Diagram" }));
	return within(await screen.findByRole("main"));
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
	expect(within(nodeLink).getByText("<b>parent</b>").tagName).not.toBe("B");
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

	fireEvent.click(main.getByText("Foreign key relations"));
	expect(main.getByText(/owner_fk/).textContent).toContain(
		"account data.items/2026",
	);
	expect(main.getByText(/parent_fk/).textContent).toContain("sales.items/2026");
	nodeLink.focus();
	expect(document.activeElement).toBe(nodeLink);
	fireEvent.click(nodeLink);
	await main.findByRole("heading", { name: "sales.items/2026" });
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
	expect(router.state.location.search).toEqual({ schema: target.schema });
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
	fireEvent.click(main.getByText("Foreign key relations"));
	expect(main.getByText(/owner_fk/)).toBeDefined();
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
