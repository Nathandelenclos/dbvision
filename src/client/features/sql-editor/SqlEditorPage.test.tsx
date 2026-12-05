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

beforeEach(() => {
	vi.stubGlobal("scrollTo", vi.fn());
	runQuery.mockImplementation(() => Response.json(result));
	fetchMock.mockImplementation(async (url: string, options: RequestInit) => {
		if (url.endsWith("/reporting"))
			return Response.json({ engine: "postgres" });
		if (url.endsWith("/structure")) return Response.json({ schemas: [] });
		if (url.endsWith("/completions"))
			return Response.json({ "public.items": ["id"] });
		if (url.endsWith("/query")) return runQuery(options);
		return new Response(null, { status: 404 });
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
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
	const editor = await screen.findByRole("textbox", { name: "SQL statement" });
	const view = EditorView.findFromDOM(
		editor.closest(".cm-editor") as HTMLElement,
	);
	if (!view) throw new Error("Missing editor view");
	act(() => view.dispatch({ changes: { from: 0, insert: statement } }));
	expect(router.state.location.pathname).toBe("/connections/reporting/sql");
	return {
		editor,
		view,
		run: screen.getByRole<HTMLButtonElement>("button", { name: "Run" }),
	};
}

function shortcut(editor: HTMLElement) {
	fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true });
}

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
	expect(await screen.findByText("1 row")).toBeDefined();
	expect(screen.getByText("<id>").tagName).not.toBe("ID");
	expect(run.disabled).toBe(false);
	expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
		"/api/connections/reporting/completions",
	);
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
		"Could not run query. (syntax)",
	);
	const diagnostics = () => {
		const positions: [number, number, string][] = [];
		forEachDiagnostic(view.state, (diagnostic, from, to) =>
			positions.push([from, to, diagnostic.message]),
		);
		return positions;
	};
	expect(diagnostics()).toEqual([[12, 13, "Could not run query. (syntax)"]]);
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
	await screen.findByText("1 row");
	expect(JSON.parse(String(runQuery.mock.lastCall?.[0].body))).toEqual({
		sql: statement,
		maxRows: 10_000,
		timeoutMs: 1000,
	});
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
