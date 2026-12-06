import { forEachDiagnostic } from "@codemirror/lint";
import { EditorView } from "@codemirror/view";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App, createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery } from "../auth/index.ts";

const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});

const result = {
	columns: [{ name: "<id>", type: "integer", kind: "number" }],
	rows: [[1]],
	truncated: false,
	durationMs: 1,
};
const statement = "select 1,\n  nope";
const runQuery =
	vi.fn<(options: RequestInit) => Response | Promise<Response>>();
const generateQuery =
	vi.fn<(options: RequestInit) => Response | Promise<Response>>();
const suggestCharts =
	vi.fn<(options: RequestInit) => Response | Promise<Response>>();

beforeEach(() => {
	vi.stubGlobal("scrollTo", vi.fn());
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
	const createRange = document.createRange.bind(document);
	vi.spyOn(document, "createRange").mockImplementation(() =>
		Object.assign(createRange(), { getClientRects: () => [] }),
	);
	runQuery.mockImplementation(() => Response.json(result));
	suggestCharts.mockImplementation(() =>
		Response.json({
			suggestions: [],
			result,
			refreshed: true,
			explanation: "Nothing to chart.",
		}),
	);
	fetchMock.mockImplementation(async (url: string, options: RequestInit) => {
		if (url.endsWith("/reporting") || url.endsWith("/archive"))
			return Response.json({ engine: "postgres" });
		if (url.endsWith("/structure")) return Response.json({ schemas: [] });
		if (url.endsWith("/completions"))
			return Response.json({ "public.items": ["id"] });
		if (url.endsWith("/query")) return runQuery(options);
		if (url.endsWith("/sql/generate")) return generateQuery(options);
		if (url.endsWith("/charts/suggest")) return suggestCharts(options);
		if (url.startsWith("/api/executions?"))
			return Response.json({ entries: [], nextCursor: null });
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

async function openEditor() {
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
	fireEvent.click(await screen.findByRole("link", { name: "SQL" }));
	expect(router.state.location.pathname).toBe("/connections/reporting/sql");
	return { ...(await fillEditor()), router };
}

async function fillEditor() {
	const editor = await screen.findByRole("textbox", { name: "SQL statement" });
	const host = editor.closest<HTMLElement>(".cm-editor");
	const view = host && EditorView.findFromDOM(host);
	if (!view) throw new Error("Missing editor view");
	act(() =>
		view.dispatch({
			changes: { from: 0, to: view.state.doc.length, insert: statement },
		}),
	);
	return {
		editor,
		view,
		run: screen.getByRole<HTMLButtonElement>("button", { name: "Run" }),
	};
}

function shortcut(editor: HTMLElement) {
	fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true });
}

it("loads SQL from chat into a new tab and preserves the existing draft", async () => {
	const { router } = await openEditor();
	await act(() =>
		router.navigate({
			to: "/connections/$connectionId/chat",
			params: { connectionId: "reporting" },
		}),
	);
	await act(() =>
		router.navigate({
			to: "/connections/$connectionId/sql",
			params: { connectionId: "reporting" },
			state: { chatSql: { connectionId: "reporting", sql: "select 42" } },
		}),
	);
	await waitFor(() => {
		expect(router.state.location.search).toHaveProperty("tab");
		expect(
			screen.getByRole("textbox", { name: "SQL statement" }).textContent,
		).toBe("select 42");
	});
	expect(runQuery).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Run" }));
	await waitFor(() => expect(runQuery).toHaveBeenCalledOnce());
	expect(JSON.parse(String(runQuery.mock.lastCall?.[0].body)).sql).toBe(
		"select 42",
	);
	await act(() => router.navigate({ href: "/connections/reporting/sql" }));
	expect(
		EditorView.findFromDOM(
			screen.getByRole("textbox", { name: "SQL statement" }),
		)?.state.doc.toString(),
	).toBe(statement);
});

it.each([
	["at the cursor", 16, 16, "select 1,\n  nope42"],
	["over the selection", 9, 16, "select 1,42"],
])("generates one undoable edit %s", async (_, anchor, head, expected) => {
	const pending = Promise.withResolvers<Response>();
	generateQuery.mockReturnValue(pending.promise);
	const { editor, view } = await openEditor();
	act(() => view.dispatch({ selection: { anchor, head } }));
	const request = screen.getByRole<HTMLInputElement>("textbox", {
		name: "Describe the query",
	});
	const generate = screen.getByRole<HTMLButtonElement>("button", {
		name: "Generate",
	});
	expect(request.maxLength).toBe(2_000);
	expect(generate.disabled).toBe(true);
	fireEvent.change(request, { target: { value: "Find the answer" } });
	fireEvent.click(generate);
	await screen.findByText("Generating SQL…");
	expect(request.disabled).toBe(true);
	expect(generate.disabled).toBe(true);
	expect(JSON.parse(String(generateQuery.mock.lastCall?.[0].body))).toEqual({
		request: "Find the answer",
	});
	pending.resolve(
		Response.json({ sql: "42", explanation: "Returns the answer." }),
	);
	expect(await screen.findByText("Returns the answer.")).toBeDefined();
	expect(view.state.doc.toString()).toBe(expected);
	expect(request.disabled).toBe(false);
	editor.focus();
	const mac = /Mac/.test(navigator.platform);
	fireEvent.keyDown(editor, { key: "z", ctrlKey: !mac, metaKey: mac });
	expect(view.state.doc.toString()).toBe(statement);
	expect(runQuery).not.toHaveBeenCalled();
});

it.each([
	[409, "llm-not-configured", /Save an API key to use AI/],
	[
		502,
		"sql-generation-failed",
		"Could not generate SQL. Check your AI settings and try again.",
	],
	[400, "Invalid SQL generation request", "Use 2,000 characters or fewer."],
	[403, "unavailable-in-demo", "Could not generate SQL."],
])(
	"announces a local message for a generation response with status %i",
	async (status, error, message) => {
		generateQuery.mockReturnValue(
			Response.json({ error, message: "private diagnostic" }, { status }),
		);
		const { view } = await openEditor();
		const request = screen.getByRole<HTMLInputElement>("textbox", {
			name: "Describe the query",
		});
		fireEvent.change(request, { target: { value: "Find the answer" } });
		expect(request.form).toBeTruthy();
		act(() => request.form?.requestSubmit());
		const feedback = await screen.findByText(message);
		expect(feedback.closest('[aria-live="polite"]')).toBeTruthy();
		if (status === 409) {
			expect(
				screen.getByRole("link", { name: "Configure AI" }).getAttribute("href"),
			).toBe("/settings/ai");
			expect(request.disabled).toBe(true);
		}
		expect(view.state.doc.toString()).toBe(statement);
		expect(runQuery).not.toHaveBeenCalled();
		expect(screen.queryByText("private diagnostic")).toBeNull();
	},
);

it("runs via Mod-Enter, blocks duplicate runs and reports the result", async () => {
	const { promise, resolve } = Promise.withResolvers<Response>();
	runQuery.mockReturnValue(promise);
	const { editor, run } = await openEditor();
	shortcut(editor);
	await waitFor(() => expect(run.disabled).toBe(true));
	shortcut(editor);
	fireEvent.click(run);
	expect(runQuery).toHaveBeenCalledOnce();
	const options = runQuery.mock.lastCall?.[0];
	expect(options?.method).toBe("POST");
	expect(JSON.parse(String(options?.body))).toEqual({
		sql: statement,
		maxRows: 1000,
		timeoutMs: 30_000,
	});
	resolve(Response.json(result));
	expect(await screen.findByText(/1 row · 1 ms/)).toBeDefined();
	expect(screen.getByRole("columnheader", { name: "<id>" })).toBeDefined();
	expect(screen.getByRole("cell", { name: "1" })).toBeDefined();
	expect(run.disabled).toBe(false);
	expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
		"/api/connections/reporting/completions",
	);
});

it("keeps a separate session draft in each SQL tab and restores it on reload", async () => {
	const { router } = await openEditor();
	fireEvent.click(screen.getByRole("button", { name: "New query" }));
	await waitFor(() => {
		expect(router.state.location.search).toHaveProperty("tab");
		expect(
			screen.getByRole("textbox", { name: "SQL statement" }).textContent,
		).toBe("");
	});
	const second = router.state.location.href;
	const { view } = await fillEditor();
	act(() =>
		view.dispatch({
			changes: { from: 0, to: view.state.doc.length, insert: "select 2" },
		}),
	);
	await act(() => router.navigate({ href: "/connections/reporting/sql" }));
	await waitFor(() =>
		expect(
			EditorView.findFromDOM(
				screen.getByRole("textbox", { name: "SQL statement" }),
			)?.state.doc.toString(),
		).toBe(statement),
	);
	cleanup();

	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	client.setQueryData(sessionQuery.queryKey, {
		user: { id: "ada" },
	} as Session);
	render(
		<App
			queryClient={client}
			router={createAppRouter(
				client,
				createMemoryHistory({ initialEntries: [second] }),
			)}
		/>,
	);
	expect(
		(await screen.findByRole("textbox", { name: "SQL statement" })).textContent,
	).toBe("select 2");
	expect(JSON.stringify(localStorage)).not.toContain("select 2");
	expect(runQuery).not.toHaveBeenCalled();
});

it("offers AI settings before submitting a request when a key is missing", async () => {
	const fetch = fetchMock.getMockImplementation();
	fetchMock.mockImplementation((url: string, options: RequestInit) =>
		url.endsWith("/llm-settings")
			? Response.json({ configured: false })
			: fetch?.(url, options),
	);
	await openEditor();
	expect(
		(await screen.findByRole("link", { name: "Configure AI" })).getAttribute(
			"href",
		),
	).toBe("/settings/ai");
	expect(
		screen.getByRole<HTMLInputElement>("textbox", {
			name: "Describe the query",
		}).disabled,
	).toBe(true);
	expect(generateQuery).not.toHaveBeenCalled();
});

it("explains the empty results and the empty query history", async () => {
	const { run } = await openEditor();
	expect(screen.getByText("Run a query to see its results.")).toBeDefined();
	fireEvent.click(screen.getByRole("button", { name: "History" }));
	const history = await screen.findByRole("dialog", { name: "Query history" });
	expect(await within(history).findByText("No queries yet.")).toBeDefined();
	fireEvent.keyDown(history, { key: "Escape" });
	fireEvent.click(run);
	expect(await screen.findByText("1 row · 1 ms")).toBeDefined();
	expect(screen.queryByText("Run a query to see its results.")).toBeNull();
});

it("keeps the result count visible on mobile and handles a forbidden history request", async () => {
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: /width\s*</.test(query),
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
	const fetch = fetchMock.getMockImplementation();
	fetchMock.mockImplementation((url: string, options: RequestInit) =>
		url.startsWith("/api/executions?")
			? new Response(null, { status: 403 })
			: fetch?.(url, options),
	);
	const { run } = await openEditor();
	fireEvent.click(run);
	expect(await screen.findByText("1 row · 1 ms")).toBeDefined();
	expect(screen.queryByRole("region", { name: "Workbench status" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "History" }));
	expect(
		await screen.findByRole("dialog", { name: "Query history" }),
	).toBeDefined();
	expect(
		await screen.findByText("Could not load query history."),
	).toBeDefined();
});

it("marks the submitted position using only the local error label", async () => {
	runQuery.mockReturnValue(
		Response.json(
			{
				error: {
					code: "syntax",
					message: "private engine diagnostic",
					position: { line: 2, column: 3 },
				},
			},
			{ status: 400 },
		),
	);
	const { run, view } = await openEditor();
	fireEvent.click(run);
	expect((await screen.findByRole("alert")).textContent).toBe(
		"The database could not parse the statement. Line 2, column 3.",
	);
	const diagnostics = () => {
		const positions: [number, number, string][] = [];
		forEachDiagnostic(view.state, (diagnostic, from, to) =>
			positions.push([from, to, diagnostic.message]),
		);
		return positions;
	};
	expect(diagnostics()).toEqual([
		[12, 13, "The database could not parse the statement."],
	]);
	expect(screen.queryByText(/private engine diagnostic/)).toBeNull();
	act(() => view.dispatch({ changes: { from: 12, to: 16, insert: "2" } }));
	expect(diagnostics()).toEqual([]);
});

it("enforces both input bounds for the mouse and keyboard", async () => {
	const { editor, run } = await openEditor();
	const maxRows = screen.getByRole("spinbutton", { name: "Row limit" });
	const timeout = screen.getByRole("spinbutton", { name: "Timeout (ms)" });
	for (const [input, value, reset] of [
		[maxRows, "0", "1000"],
		[maxRows, "10001", "1000"],
		[maxRows, "1.5", "1000"],
		[timeout, "999", "30000"],
		[timeout, "300001", "30000"],
		[timeout, "", "30000"],
	] as const) {
		fireEvent.change(input, { target: { value } });
		fireEvent.click(run);
		shortcut(editor);
		expect(runQuery).not.toHaveBeenCalled();
		fireEvent.change(input, { target: { value: reset } });
	}
	fireEvent.change(maxRows, { target: { value: "10000" } });
	fireEvent.change(timeout, { target: { value: "1000" } });
	fireEvent.click(run);
	await screen.findByText(/1 row · 1 ms/);
	expect(JSON.parse(String(runQuery.mock.lastCall?.[0].body))).toEqual({
		sql: statement,
		maxRows: 10_000,
		timeoutMs: 1000,
	});
});

it("announces truncation and downloads the loaded rows, then revokes the URL", async () => {
	runQuery.mockReturnValue(Response.json({ ...result, truncated: true }));
	const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:query");
	const revokeObjectURL = vi.fn();
	vi.stubGlobal(
		"URL",
		class extends URL {
			static override createObjectURL = createObjectURL;
			static override revokeObjectURL = revokeObjectURL;
		},
	);
	const click = vi
		.spyOn(HTMLAnchorElement.prototype, "click")
		.mockImplementation(function (this: HTMLAnchorElement) {
			expect(this.download).toMatch(/^query-\d{4}-\d{2}-\d{2}\.csv$/);
			expect(this.href).toBe("blob:query");
			expect(revokeObjectURL).not.toHaveBeenCalled();
		});
	const { run } = await openEditor();
	const download = screen.getByRole<HTMLButtonElement>("button", {
		name: "Download CSV",
	});
	expect(download.disabled).toBe(true);
	fireEvent.click(run);
	expect(
		await screen.findByText("Showing only the first 1 row."),
	).toBeDefined();
	expect(download.disabled).toBe(false);
	fireEvent.click(download);
	expect(click).toHaveBeenCalledOnce();
	const blob = createObjectURL.mock.lastCall?.[0];
	if (!blob) throw new Error("Missing CSV Blob");
	expect(blob.type).toBe("text/csv;charset=utf-8");
	expect(await blob.text()).toBe("<id>\r\n1\r\n");
	await waitFor(() =>
		expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:query"),
	);
});

it("clears the previous rows and disables export while a new query runs", async () => {
	const next = Promise.withResolvers<Response>();
	runQuery
		.mockReturnValueOnce(Response.json(result))
		.mockReturnValueOnce(next.promise);
	const { run } = await openEditor();
	fireEvent.click(run);
	await screen.findByRole("grid", { name: "Results" });
	fireEvent.click(run);
	await screen.findByText("Running query…");
	expect(screen.queryByRole("grid", { name: "Results" })).toBeNull();
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Download CSV" })
			.disabled,
	).toBe(true);
	next.resolve(Response.json({ ...result, rows: [[2]] }));
	expect(await screen.findByRole("cell", { name: "2" })).toBeDefined();
	expect(screen.queryByRole("cell", { name: "1" })).toBeNull();
});

it("ignores an older response after running on a different connection", async () => {
	const older = Promise.withResolvers<Response>();
	runQuery
		.mockReturnValueOnce(older.promise)
		.mockReturnValueOnce(Response.json({ ...result, rows: [[2]] }));
	const { run, router } = await openEditor();
	fireEvent.click(run);
	await screen.findByText("Running query…");
	await act(() =>
		router.navigate({
			to: "/connections/$connectionId/sql",
			params: { connectionId: "archive" },
		}),
	);
	const latest = await fillEditor();
	fireEvent.click(latest.run);
	expect(await screen.findByRole("cell", { name: "2" })).toBeDefined();
	await act(async () => older.resolve(Response.json(result)));
	expect(screen.getByRole("cell", { name: "2" })).toBeDefined();
	expect(screen.queryByRole("cell", { name: "1" })).toBeNull();
});

it("shows a local message when the request body is too large", async () => {
	runQuery.mockReturnValue(
		Response.json({ error: "Request body too large" }, { status: 413 }),
	);
	const { run } = await openEditor();
	fireEvent.click(run);
	expect((await screen.findByRole("alert")).textContent).toBe(
		"The statement is too large to send.",
	);
	expect(run.disabled).toBe(false);
});

it("lists history and loads complete SQL into the editor without running it", async () => {
	const fetch = fetchMock.getMockImplementation();
	fetchMock.mockImplementation((url: string, options: RequestInit) => {
		if (!url.startsWith("/api/executions?")) return fetch?.(url, options);
		const params = new URLSearchParams(url.split("?")[1]);
		expect(params.get("connectionId")).toBe("reporting");
		expect(params.get("origin")).toBe("sql-editor");
		const createdAt = "2026-12-05T12:00:00.000Z";
		const entry = {
			id: "c",
			createdAt,
			durationMs: 42,
			status: "ok",
			rowCount: 2,
		};
		if (params.has("beforeId")) {
			expect(params.get("beforeId")).toBe("b");
			expect(params.get("beforeCreatedAt")).toBe(createdAt);
			return Response.json({
				entries: [
					{
						...entry,
						id: "a",
						status: "error",
						rowCount: null,
						statement: { state: "unreadable" },
					},
				],
				nextCursor: null,
			});
		}
		return Response.json({
			entries: [
				{ ...entry, statement: { state: "complete", text: "SELECT '<id>'" } },
				{
					...entry,
					id: "b",
					statement: { state: "truncated", text: "SELECT " },
				},
			],
			nextCursor: { id: "b", createdAt },
		});
	});

	const { editor } = await openEditor();
	fireEvent.click(screen.getByRole("button", { name: "History" }));
	const load = await screen.findByRole("button", { name: /SELECT '<id>'/ });
	expect(screen.getAllByText(/Succeeded · 42 ms · 2 rows/)).toHaveLength(2);
	expect(screen.getByText("Statement clipped to 8 KiB")).toBeDefined();
	expect(
		screen.getByText("Statement clipped to 8 KiB").closest("button"),
	).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Load older queries" }));
	expect(await screen.findByText("Statement unreadable")).toBeDefined();
	expect(screen.getByText("Statement unreadable").closest("button")).toBeNull();
	expect(screen.getByText(/Failed · 42 ms/)).toBeDefined();

	fireEvent.click(load);
	expect(editor.textContent).toBe("SELECT '<id>'");
	await waitFor(() => expect(document.activeElement).toBe(editor));
	expect(runQuery).not.toHaveBeenCalled();
});

it("suggests charts for the last successful statement, not for edits or failed runs", async () => {
	const { run, view } = await openEditor();
	expect(screen.queryByRole("button", { name: "Suggest charts" })).toBeNull();
	fireEvent.change(screen.getByLabelText("Row limit"), {
		target: { value: "25" },
	});
	fireEvent.change(screen.getByLabelText("Timeout (ms)"), {
		target: { value: "2000" },
	});
	fireEvent.click(run);
	const suggest = await screen.findByRole("button", { name: "Suggest charts" });

	// An edit that was never run does not change the source.
	act(() =>
		view.dispatch({
			changes: { from: 0, to: view.state.doc.length, insert: "select 2" },
		}),
	);
	fireEvent.click(suggest);
	expect(await screen.findByText("Nothing to chart.")).toBeDefined();
	expect(screen.getByText(/The query was run again/)).toBeDefined();
	expect(JSON.parse(String(suggestCharts.mock.lastCall?.[0].body))).toEqual({
		source: { type: "query", sql: statement, maxRows: 25, timeoutMs: 2000 },
	});

	// A failed run replaces the result: nothing is left to suggest from.
	runQuery.mockImplementation(() =>
		Response.json({ error: { code: "syntax" } }, { status: 400 }),
	);
	fireEvent.click(run);
	await screen.findByRole("alert");
	expect(screen.queryByRole("button", { name: "Suggest charts" })).toBeNull();
	expect(screen.queryByText("Nothing to chart.")).toBeNull();
});

it("drops the suggestions of a result that a new run replaced", async () => {
	const { run } = await openEditor();
	fireEvent.click(run);
	fireEvent.click(
		await screen.findByRole("button", { name: "Suggest charts" }),
	);
	await screen.findByText("Nothing to chart.");
	fireEvent.click(run);
	await waitFor(() => expect(runQuery).toHaveBeenCalledTimes(2));
	await screen.findByRole("button", { name: "Suggest charts" });
	expect(screen.queryByText("Nothing to chart.")).toBeNull();
});
