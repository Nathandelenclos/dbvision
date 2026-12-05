import * as sqlLanguage from "@codemirror/lang-sql";
import { forEachDiagnostic } from "@codemirror/lint";
import { EditorView } from "@codemirror/view";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SqlEditor } from "./SqlEditor.tsx";

vi.mock(import("@codemirror/lang-sql"), async (importOriginal) => {
	const actual = await importOriginal();
	return { ...actual, sql: vi.fn(actual.sql) };
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("updates completions without replacing the editor or losing the statement", () => {
	const props = {
		engine: "postgres",
		onChange: vi.fn(),
		onRun: vi.fn(),
	} as const;
	const { container, rerender } = render(<SqlEditor {...props} />);
	const editor = container.querySelector<HTMLElement>(".cm-editor");
	const view = editor && EditorView.findFromDOM(editor);
	if (!view) throw new Error("Missing editor view");
	view.dispatch({ changes: { from: 0, insert: "select 1" } });

	const schema = { "public.items": ["id"] };
	rerender(<SqlEditor {...props} schema={schema} />);
	expect(sqlLanguage.sql).toHaveBeenLastCalledWith({
		dialect: sqlLanguage.PostgreSQL,
		schema,
		defaultSchema: "public",
	});
	expect(view.state.doc.toString()).toBe("select 1");
	expect(container.querySelector(".cm-editor")).toBe(editor);
});

it.each([
	["postgres", sqlLanguage.PostgreSQL, "public"],
	["mysql", sqlLanguage.MySQL, "shop"],
	["mssql", sqlLanguage.MSSQL, "dbo"],
	["sqlite", sqlLanguage.SQLite, "main"],
] as const)(
	"uses the %s dialect and destroys the view on unmount",
	(engine, dialect, defaultSchema) => {
		const destroy = vi.spyOn(EditorView.prototype, "destroy");
		const schema = { "public.items": ["id"] };
		const { unmount } = render(
			<SqlEditor
				engine={engine}
				database="shop"
				schema={schema}
				onChange={vi.fn()}
				onRun={vi.fn()}
			/>,
		);
		expect(
			screen.getByRole("textbox", { name: "SQL statement" }),
		).toBeDefined();
		expect(sqlLanguage.sql).toHaveBeenLastCalledWith({
			dialect,
			schema,
			defaultSchema,
		});
		unmount();
		expect(destroy).toHaveBeenCalledOnce();
		expect(screen.queryByRole("textbox", { name: "SQL statement" })).toBeNull();
	},
);

it.each(["custo", "public.custo"])(
	"offers customers for %s",
	async (prefix) => {
		render(
			<SqlEditor
				engine="postgres"
				schema={{ "public.customers": ["id"] }}
				onChange={vi.fn()}
				onRun={vi.fn()}
			/>,
		);
		const editor = screen.getByRole("textbox", { name: "SQL statement" });
		const host = editor.closest<HTMLElement>(".cm-editor");
		const view = host && EditorView.findFromDOM(host);
		if (!view) throw new Error("Missing editor view");
		const statement = `select * from ${prefix}`;
		act(() =>
			view.dispatch({
				changes: { from: 0, insert: statement },
				selection: { anchor: statement.length },
			}),
		);
		fireEvent.keyDown(editor, { key: " ", code: "Space", ctrlKey: true });
		expect(
			await screen.findByRole("option", { name: "customers" }),
		).toBeDefined();
	},
);

it("clamps a position outside the document to its bounds", () => {
	const { container } = render(
		<SqlEditor
			engine="postgres"
			problem={{ line: 9, column: 99, message: "late" }}
			onChange={vi.fn()}
			onRun={vi.fn()}
		/>,
	);
	const editor = container.querySelector<HTMLElement>(".cm-editor");
	const view = editor && EditorView.findFromDOM(editor);
	if (!view) throw new Error("Missing editor view");
	const found: [number, number][] = [];
	forEachDiagnostic(view.state, (_, from, to) => found.push([from, to]));
	expect(found).toEqual([[0, 0]]);
});
