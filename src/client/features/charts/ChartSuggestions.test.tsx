import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	RouterContextProvider,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery } from "../auth/index.ts";
import type { ChartSource } from "./api.ts";
import { ChartSuggestions } from "./ChartSuggestions.tsx";

vi.mock("echarts/core", () => ({
	use: vi.fn(),
	init: () => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }),
}));

const table: ChartSource = { type: "table", schema: "public", name: "sales" };
const query: ChartSource = {
	type: "query",
	sql: "select day, amount from sales",
	maxRows: 500,
	timeoutMs: 5_000,
};
const result = {
	columns: [
		{ name: "day", type: "text", kind: "text" },
		{ name: "amount", type: "integer", kind: "number" },
	],
	rows: [
		["Monday", 4],
		["Tuesday", 5],
	],
	truncated: false,
	durationMs: 1,
};
const spec = (title: string) => ({
	type: "bar",
	title,
	sql: "select day, amount from sales",
	x: "day",
	y: ["amount"],
	aggregation: "none",
});
const suggestions = [
	spec("Sales by day"),
	spec("Share of sales"),
	{
		type: "kpi",
		title: "Total sales",
		sql: query.sql,
		value: "amount",
		aggregation: "sum",
	},
];
const suggest = vi.fn<(init: RequestInit) => Response | Promise<Response>>();

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	suggest.mockImplementation(() =>
		Response.json({ suggestions, result, refreshed: false }),
	);
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) =>
			url === "/api/connections/reporting/charts/suggest"
				? suggest(init)
				: new Response(null, { status: 404 }),
		),
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

function show(source: ChartSource) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	queryClient.setQueryData(sessionQuery.queryKey, {
		user: { id: "ada" },
	} as Session);
	const router = createAppRouter(queryClient, createMemoryHistory());
	return render(
		<QueryClientProvider client={queryClient}>
			<RouterContextProvider router={router}>
				<ChartSuggestions connectionId="reporting" source={source} />
			</RouterContextProvider>
		</QueryClientProvider>,
	);
}

function suggestButton() {
	return screen.getByRole<HTMLButtonElement>("button", {
		name: "Suggest charts",
	});
}

async function openPreview(title: string) {
	const trigger = await screen.findByRole("button", {
		name: `View full-size chart of ${title}`,
	});
	const dialog = screen
		.getAllByRole<HTMLDialogElement>("dialog", { hidden: true })
		.find((candidate) => candidate.getAttribute("aria-label") === title);
	if (!dialog) throw new Error(`Missing dialog for ${title}`);
	// The DOM test environment lacks native modal focus and dismissal.
	Object.assign(dialog, {
		showModal: () => {
			dialog.open = true;
			within(dialog)
				.getByRole("button", { name: "Close full-size chart" })
				.focus();
		},
		close: () => {
			dialog.open = false;
			fireEvent(dialog, new Event("close"));
		},
	});
	trigger.focus();
	fireEvent.click(trigger);
	return { trigger, dialog };
}

it.each([
	["a table", table],
	["a query result", query],
])("sends the source of %s", async (_, source) => {
	show(source);
	expect(suggest).not.toHaveBeenCalled();
	fireEvent.click(suggestButton());
	await screen.findByText("Suggested charts");
	expect(suggest).toHaveBeenCalledOnce();
	expect(JSON.parse(String(suggest.mock.lastCall?.[0].body))).toEqual({
		source,
	});
});

it("shows loading, then one preview per suggestion over the shared result", async () => {
	const pending = Promise.withResolvers<Response>();
	suggest.mockReturnValue(pending.promise);
	show(table);
	const button = suggestButton();
	button.focus();
	fireEvent.click(button);
	expect((await screen.findByRole("status")).textContent).toBe(
		"Suggesting charts…",
	);
	expect(button.getAttribute("aria-disabled")).toBe("true");
	expect(document.activeElement).toBe(button);
	fireEvent.click(button);
	expect(suggest).toHaveBeenCalledOnce();
	pending.resolve(Response.json({ suggestions, result, refreshed: false }));
	await screen.findByText("Suggested charts");
	expect(screen.queryByText("Suggesting charts…")).toBeNull();
	for (const { title } of suggestions) {
		expect(
			await screen.findByRole("button", {
				name: `View full-size chart of ${title}`,
			}),
		).toBeDefined();
	}
	expect(
		screen.getByRole("img", { name: "Sales by day", description: /2 rows/ }),
	).toBeDefined();
	expect(
		screen.getByRole("img", { name: "Share of sales", description: /2 rows/ }),
	).toBeDefined();
	expect(screen.getByText("9")).toBeDefined();
	expect(screen.queryByText(/refreshed/i)).toBeNull();
	expect(button.getAttribute("aria-disabled")).toBe("false");
});

it("labels a re-run query and a truncated result", async () => {
	suggest.mockImplementation(() =>
		Response.json({
			suggestions,
			result: { ...result, truncated: true },
			refreshed: true,
		}),
	);
	show(query);
	fireEvent.click(suggestButton());
	expect(await screen.findByText(/The query was run again/)).toBeDefined();
	expect(screen.getByText(/first 2 rows/)).toBeDefined();
});

it("explains why nothing was suggested", async () => {
	suggest.mockImplementation(() =>
		Response.json({
			suggestions: [],
			result: { ...result, rows: [] },
			refreshed: false,
			explanation: "The table has no rows to chart.",
		}),
	);
	show(table);
	fireEvent.click(suggestButton());
	expect(
		await screen.findByText("The table has no rows to chart."),
	).toBeDefined();
	expect(screen.queryByText("Suggested charts")).toBeNull();
	expect(screen.queryByRole("button", { name: /full size/ })).toBeNull();
});

it("falls back to a generic message when the empty answer has no explanation", async () => {
	suggest.mockImplementation(() =>
		Response.json({ suggestions: [], result, refreshed: false }),
	);
	show(table);
	fireEvent.click(suggestButton());
	expect(await screen.findByText("No chart fits this data.")).toBeDefined();
});

it.each([
	[404, { error: "Table not found" }, "This table no longer exists."],
	[404, { error: "Connection not found" }, "This connection no longer exists."],
	[
		413,
		{ error: "Request body too large" },
		"The statement is too large to send.",
	],
	[
		502,
		{ error: "chart-suggestion-failed" },
		"Could not suggest charts. Check your AI settings and try again.",
	],
	[400, { error: { code: "syntax" } }, "Could not suggest charts. (syntax)"],
	[500, { error: "Internal Server Error" }, "Could not suggest charts."],
])(
	"reports a %s error and lets the user retry",
	async (status, body, label) => {
		suggest.mockImplementationOnce(() => Response.json(body, { status }));
		show(table);
		fireEvent.click(suggestButton());
		expect((await screen.findByRole("alert")).textContent).toBe(label);
		expect(suggestButton().getAttribute("aria-disabled")).toBe("false");
		fireEvent.click(suggestButton());
		await screen.findByText("Suggested charts");
		expect(screen.queryByRole("alert")).toBeNull();
	},
);

it("asks for an API key when AI is not configured", async () => {
	suggest.mockImplementation(() =>
		Response.json({ error: "llm-not-configured" }, { status: 409 }),
	);
	show(table);
	fireEvent.click(suggestButton());
	const link = await within(screen.getByRole("status")).findByRole("link", {
		name: "Configure AI",
	});
	expect(link.getAttribute("href")).toBe("/settings/ai");
	expect(screen.queryByRole("alert")).toBeNull();
	expect(suggestButton().getAttribute("aria-disabled")).toBe("true");
	fireEvent.click(suggestButton());
	expect(suggest).toHaveBeenCalledOnce();
});

it("opens a preview in a dialog that Escape closes, returning focus to the preview", async () => {
	show(table);
	fireEvent.click(suggestButton());
	const { trigger, dialog } = await openPreview("Share of sales");
	expect(
		screen.getByRole("dialog", {
			name: "Share of sales",
			description: "2 rows",
		}),
	).toBe(dialog);
	const chart = await within(dialog).findByRole("img", {
		name: "Share of sales",
		description: /2 rows/,
	});
	expect(chart.className).toContain("h-[min(70dvh,48rem)]");
	await waitFor(() =>
		expect(dialog.contains(document.activeElement)).toBe(true),
	);
	fireEvent(dialog, new Event("cancel", { cancelable: true }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(document.activeElement).toBe(trigger);
	expect(suggest).toHaveBeenCalledOnce();
});

it("expands a KPI and closes it with its Close button", async () => {
	show(table);
	fireEvent.click(suggestButton());
	const { trigger, dialog } = await openPreview("Total sales");
	expect(await within(dialog).findByText("9")).toBeDefined();
	fireEvent.click(
		within(dialog).getByRole("button", { name: "Close full-size chart" }),
	);
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(document.activeElement).toBe(trigger);
});

it("keeps a chart that cannot render from breaking the page", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	suggest.mockImplementation(() =>
		Response.json({
			suggestions: [spec("Sales by day"), { ...spec("Broken"), x: "missing" }],
			result,
			refreshed: false,
		}),
	);
	show(table);
	fireEvent.click(suggestButton());
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not display this chart.",
	);
	expect(screen.getByRole("img", { name: "Sales by day" })).toBeDefined();
	expect(suggestButton().getAttribute("aria-disabled")).toBe("false");
});
