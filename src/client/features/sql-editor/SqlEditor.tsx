import { MSSQL, MySQL, PostgreSQL, SQLite, sql } from "@codemirror/lang-sql";
import {
	type Diagnostic,
	diagnosticCount,
	setDiagnostics,
} from "@codemirror/lint";
import { Compartment, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Engine } from "../../../server/target-databases/domain/port.ts";

const dialects = {
	postgres: PostgreSQL,
	mysql: MySQL,
	mssql: MSSQL,
	sqlite: SQLite,
} satisfies Record<Engine, unknown>;

const defaultSchemas = { postgres: "public", mssql: "dbo", sqlite: "main" };

const editorTheme = EditorView.theme({
	"&.cm-editor": {
		minHeight: "12rem",
		backgroundColor: "var(--card)",
		color: "var(--foreground)",
	},
	"&.cm-focused": { outline: "2px solid var(--ring)", outlineOffset: "2px" },
	".cm-scroller": {
		overflow: "auto",
		maxHeight: "50vh",
		fontFamily: "var(--font-mono)",
	},
	".cm-gutters": {
		backgroundColor: "var(--muted)",
		color: "var(--muted-foreground)",
		borderColor: "var(--border)",
	},
	".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--muted)" },
	".cm-cursor": { borderLeftColor: "var(--foreground)" },
	"& .cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
		backgroundColor: "var(--selection)",
	},
	".cm-tooltip": {
		backgroundColor: "var(--popover)",
		color: "var(--popover-foreground)",
		borderColor: "var(--border)",
	},
	".cm-tooltip-autocomplete > ul > li[aria-selected]": {
		backgroundColor: "var(--selection)",
		color: "var(--foreground)",
	},
	// The fallback highlighter in basicSetup uses a light palette.
	".dark & .cm-line span": { color: "var(--foreground)" },
});

type SqlProblem = { line: number; column?: number; message: string };

export function SqlEditor({
	engine,
	database,
	schema,
	problem,
	loadedStatement,
	proposal,
	onChange,
	onRun,
}: {
	engine: Engine;
	database?: string | null;
	schema?: Record<string, string[]>;
	problem?: SqlProblem;
	loadedStatement?: { sql: string };
	proposal?: { sql: string };
	onChange: (statement: string) => void;
	onRun: () => void;
}) {
	const host = useRef<HTMLDivElement>(null);
	const view = useRef<EditorView>(null);
	const [language] = useState(() => new Compartment());
	const changeStatement = useEffectEvent(onChange);
	const runStatement = useEffectEvent(onRun);

	useEffect(() => {
		if (!host.current) return;
		const editor = new EditorView({
			parent: host.current,
			extensions: [
				basicSetup,
				editorTheme,
				language.of([]),
				EditorView.contentAttributes.of({ "aria-label": "SQL statement" }),
				EditorView.updateListener.of((update) => {
					if (update.docChanged) changeStatement(update.state.doc.toString());
				}),
				Prec.highest(
					keymap.of([
						{
							key: "Mod-Enter",
							run: () => {
								runStatement();
								return true;
							},
						},
					]),
				),
			],
		});
		view.current = editor;
		return () => {
			view.current = null;
			editor.destroy();
		};
	}, [language]);

	useEffect(() => {
		const defaultSchema =
			engine === "mysql" ? (database ?? undefined) : defaultSchemas[engine];
		view.current?.dispatch({
			effects: language.reconfigure(
				sql({ dialect: dialects[engine], schema, defaultSchema }),
			),
		});
	}, [database, engine, language, schema]);

	useEffect(() => {
		const editor = view.current;
		if (
			!editor ||
			!loadedStatement ||
			loadedStatement.sql === editor.state.doc.toString()
		)
			return;
		editor.dispatch({
			changes: {
				from: 0,
				to: editor.state.doc.length,
				insert: loadedStatement.sql,
			},
		});
	}, [loadedStatement]);

	useEffect(() => {
		const editor = view.current;
		if (!editor || !proposal) return;
		const { from, to } = editor.state.selection.main;
		editor.dispatch({
			changes: { from, to, insert: proposal.sql },
			selection: { anchor: from + editor.state.toText(proposal.sql).length },
			scrollIntoView: true,
			userEvent: "input.generate",
		});
	}, [proposal]);

	useEffect(() => {
		const editor = view.current;
		if (!editor) return;
		const { state } = editor;
		const diagnostics: Diagnostic[] = [];
		if (problem) {
			const line = state.doc.line(Math.min(problem.line, state.doc.lines));
			const offset = Math.min((problem.column ?? 1) - 1, line.length);
			const from = line.from + offset;
			const length =
				Array.from(line.text.slice(offset, offset + 2))[0]?.length ?? 0;
			diagnostics.push({
				from,
				to: from + length,
				severity: "error",
				message: problem.message,
			});
		}
		if (diagnostics.length || diagnosticCount(state)) {
			editor.dispatch(setDiagnostics(state, diagnostics));
		}
	}, [problem]);

	return <div className="min-w-0 rounded-md border" ref={host} />;
}
