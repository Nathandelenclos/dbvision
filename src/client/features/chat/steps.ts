import type { SavedConnection } from "../connections/index.ts";

type AiDataMode = SavedConnection["aiDataMode"];

/** One tool call of an answer, as shown to the user. */
export interface Step {
	name: string;
	sql?: string;
	rowCount?: number;
	errorCode?: string;
	chartTitle?: string;
}

const labels: Record<string, string> = {
	list_connections: "Listed connections",
	list_tables: "Listed tables",
	describe_table: "Read schema",
	sample_rows: "Sampled rows",
	run_query: "Ran query",
	render_chart: "Rendered chart",
};

const errors: Record<string, string> = {
	"table-not-found": "The table was not found.",
	"data-mode-forbids-rows": "This connection does not share rows with the AI.",
	"tool-failed": "The step failed.",
};

export function stepLabel(name: string) {
	return labels[name] ?? name.replaceAll("_", " ");
}

/** An error code in words. Unknown codes are spelled out rather than hidden. */
export function errorWords(code: string) {
	if (errors[code]) return errors[code];
	const words = code.replaceAll("-", " ");
	return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

export function rowsLabel(count: number) {
	return `${count} ${count === 1 ? "row" : "rows"}`;
}

const maxSampleRows = 20;

/** Historical turns do not record the mode used for each tool result. */
export function rowsSharedInMode(mode: AiDataMode, steps: Step[]) {
	if (mode === "schema") return 0;
	return steps.reduce((total, { name, rowCount = 0 }) => {
		if (name === "sample_rows")
			return total + Math.min(rowCount, maxSampleRows);
		if (name === "run_query")
			return (
				total +
				(mode === "results" ? rowCount : Math.min(rowCount, maxSampleRows))
			);
		return total;
	}, 0);
}

export const modeSummary: Record<AiDataMode, string> = {
	schema:
		"Table and column names, and the number of rows a query returns. No row values.",
	samples: "Table and column names, and up to 20 rows per tool result.",
	results:
		"Table and column names, and every row a query returns, up to the tool limit.",
};
