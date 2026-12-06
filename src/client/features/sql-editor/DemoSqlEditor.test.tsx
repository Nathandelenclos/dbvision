import { EditorView } from "@codemirror/view";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery } from "../auth/index.ts";
import { capabilitiesQuery } from "../demo/index.ts";
import { demoPresets } from "./demo-presets.ts";

vi.mock("echarts/core", () => ({
	use: vi.fn(),
	init: () => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }),
}));

const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});
const runQuery =
	vi.fn<(options: RequestInit) => Response | Promise<Response>>();
const monthly = demoPresets.find(({ id }) => id === "orders-per-month");

beforeEach(() => {
	vi.stubGlobal("scrollTo", vi.fn());
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
	const createRange = document.createRange.bind(document);
	vi.spyOn(document, "createRange").mockImplementation(() =>
		Object.assign(createRange(), { getClientRects: () => [] }),
	);
	fetchMock.mockImplementation(async (url: string, options: RequestInit) => {
		if (url.endsWith("/shop")) return Response.json({ engine: "postgres" });
		if (url.endsWith("/structure")) return Response.json({ schemas: [] });
		if (url.endsWith("/completions")) return Response.json({});
		if (url.endsWith("/query")) return runQuery(options);
		return new Response(null, { status: 404 });
	});
});

afterEach(() => {
	cleanup();
	localStorage.clear();
	sessionStorage.clear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.resetAllMocks();
});

async function openEditor(demo: boolean) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	client.setQueryData(capabilitiesQuery.queryKey, { demoMode: demo });
	client.setQueryData(sessionQuery.queryKey, {
		user: { id: "visitor" },
	} as Session);
	const router = createAppRouter(
		client,
		createMemoryHistory({ initialEntries: ["/connections/shop/sql"] }),
	);
	render(<App queryClient={client} router={router} />);
	await screen.findByRole("textbox", { name: "SQL statement" });
}

function editorText() {
	const host = screen
		.getByRole("textbox", { name: "SQL statement" })
		.closest<HTMLElement>(".cm-editor");
	const view = host && EditorView.findFromDOM(host);
	return view?.state.doc.toString();
}

const answer = (rows: unknown[][], columns: string[]) =>
	Response.json({
		columns: columns.map((name) => ({ name, type: "text", kind: "text" })),
		rows,
		truncated: false,
		durationMs: 3,
	});

describe("SQL editor in a demo", () => {
	it("offers the reviewed examples in place of AI generation and history", async () => {
		await openEditor(true);

		const examples = screen.getByRole("region", { name: "Example queries" });
		expect(within(examples).getAllByRole("button")).toHaveLength(
			demoPresets.length,
		);
		expect(demoPresets.length).toBeGreaterThanOrEqual(4);
		expect(demoPresets.length).toBeLessThanOrEqual(6);
		expect(demoPresets.filter(({ chart }) => chart)).toHaveLength(1);
		expect(examples.textContent).toContain("100 rows and 2 seconds");
		expect(screen.queryByLabelText("Describe the query")).toBeNull();
		expect(screen.queryByRole("button", { name: "History" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Suggest charts" })).toBeNull();
	});

	it("starts the limits at the demo caps and stops them there", async () => {
		await openEditor(true);

		expect(screen.getByText("Limit 100")).toBeDefined();
		expect(screen.getByText("Timeout 2 s")).toBeDefined();
		expect(screen.getByLabelText("Row limit").getAttribute("max")).toBe("100");
		expect(screen.getByLabelText("Timeout (ms)").getAttribute("max")).toBe(
			"2000",
		);
	});

	it("puts an example in the editor and runs it with one click", async () => {
		runQuery.mockImplementation(() =>
			answer([["paid", 2500]], ["status", "orders"]),
		);
		await openEditor(true);
		const preset = demoPresets[1];
		if (!preset) throw new Error("Missing example");

		fireEvent.click(screen.getByRole("button", { name: preset.title }));

		await waitFor(() => expect(runQuery).toHaveBeenCalledTimes(1));
		expect(JSON.parse(String(runQuery.mock.calls[0]?.[0].body))).toEqual({
			sql: preset.sql,
			maxRows: 100,
			timeoutMs: 2000,
		});
		expect(editorText()).toBe(preset.sql);
		expect(await screen.findByText("1 row · 3 ms")).toBeDefined();
	});

	it("tells the visitor the demo is busy when the concurrency cap answers 429", async () => {
		runQuery.mockImplementation(() =>
			Response.json({ error: "Too many queries are running" }, { status: 429 }),
		);
		await openEditor(true);

		fireEvent.click(screen.getByRole("button", { name: "Browse customers" }));

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toBe(
			"The demo is busy. Wait a few seconds, then run the query again.",
		);
		// The visitor can retry from the same screen.
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name: "Run" }).disabled,
		).toBe(false);
	});

	it("draws the checked-in chart for the chart example, without suggesting charts", async () => {
		if (!monthly?.chart) throw new Error("Missing chart example");
		runQuery.mockImplementation(() =>
			answer(
				[
					["2024-01", 410],
					["2024-02", 388],
				],
				["month", "orders"],
			),
		);
		await openEditor(true);
		const chart = screen.getByRole("region", { name: "Chart" });
		expect(chart.textContent).toContain("Run the “Orders per month” example");

		fireEvent.click(screen.getByRole("button", { name: monthly.title }));

		expect(await within(chart).findByRole("figure")).toBeDefined();
		expect(within(chart).getByText("Orders per month")).toBeDefined();
		expect(
			within(chart).queryByRole("button", { name: "Suggest charts" }),
		).toBeNull();
	});

	it("shows no chart for an example that has none", async () => {
		runQuery.mockImplementation(() =>
			answer([["paid", 1]], ["status", "orders"]),
		);
		await openEditor(true);

		fireEvent.click(screen.getByRole("button", { name: "Orders per status" }));

		await screen.findByText("1 row · 3 ms");
		expect(
			within(screen.getByRole("region", { name: "Chart" })).queryByRole(
				"figure",
			),
		).toBeNull();
	});
});

describe("SQL editor outside a demo", () => {
	it("keeps AI generation, history and the usual limits", async () => {
		await openEditor(false);

		expect(
			screen.queryByRole("region", { name: "Example queries" }),
		).toBeNull();
		expect(screen.getByLabelText("Describe the query")).toBeDefined();
		expect(screen.getByRole("button", { name: "History" })).toBeDefined();
		expect(screen.getByText("Limit 1,000")).toBeDefined();
		expect(screen.getByLabelText("Row limit").getAttribute("max")).toBe(
			"10000",
		);
	});
});
