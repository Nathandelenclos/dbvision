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

vi.mock("./Chart.tsx", () => ({
	Chart: ({
		spec,
		data,
		large,
		expandable,
	}: {
		spec: { title: string };
		data: { rows: unknown[] };
		large?: boolean;
		expandable?: boolean;
	}) => {
		if (spec.title === "Broken") throw new Error("render failed");
		return (
			<p>
				{large ? "Large" : "Preview"} of {spec.title}: {data.rows.length} rows
				{expandable === false && " (not expandable)"}
			</p>
		);
	},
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
const suggestions = ["Sales by day", "Share of sales", "Total sales"].map(spec);
const suggest = vi.fn<(init: RequestInit) => Response | Promise<Response>>();

beforeEach(() => {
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
	fireEvent.click(suggestButton());
	expect((await screen.findByRole("status")).textContent).toBe(
		"Suggesting charts…",
	);
	expect(suggestButton().disabled).toBe(true);
	pending.resolve(Response.json({ suggestions, result, refreshed: false }));
	await screen.findByText("Suggested charts");
	expect(screen.queryByText("Suggesting charts…")).toBeNull();
	for (const { title } of suggestions) {
		expect(screen.getByText(`Preview of ${title}: 2 rows (not expandable)`));
		expect(screen.getByRole("button", { name: `View full size of ${title}` }));
	}
	expect(screen.queryByText(/refreshed/i)).toBeNull();
	expect(suggestButton().disabled).toBe(false);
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
		expect(suggestButton().disabled).toBe(false);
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
	const link = await screen.findByRole("link", { name: "Configure AI" });
	expect(link.getAttribute("href")).toBe("/settings/ai");
	expect(screen.queryByRole("alert")).toBeNull();
	expect(suggestButton().disabled).toBe(true);
});

it("opens a preview in a dialog that Escape closes, returning focus to the preview", async () => {
	show(table);
	fireEvent.click(suggestButton());
	await screen.findByText("Suggested charts");
	const trigger = screen.getByRole<HTMLButtonElement>("button", {
		name: "View full size of Share of sales",
	});
	trigger.focus();
	fireEvent.click(trigger);
	const dialog = await screen.findByRole("dialog", { name: "Share of sales" });
	expect(
		within(dialog).getByText(
			"Large of Share of sales: 2 rows (not expandable)",
		),
	).toBeDefined();
	await waitFor(() =>
		expect(dialog.contains(document.activeElement)).toBe(true),
	);
	fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(document.activeElement).toBe(trigger);
});

it("closes the dialog with its Close button", async () => {
	show(table);
	fireEvent.click(suggestButton());
	await screen.findByText("Suggested charts");
	fireEvent.click(
		screen.getByRole("button", { name: "View full size of Total sales" }),
	);
	const dialog = await screen.findByRole("dialog");
	fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps a chart that cannot render from breaking the page", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	suggest.mockImplementation(() =>
		Response.json({
			suggestions: [spec("Sales by day"), spec("Broken")],
			result,
			refreshed: false,
		}),
	);
	show(table);
	fireEvent.click(suggestButton());
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not display the charts. Try again.",
	);
	expect(suggestButton().disabled).toBe(false);
});
