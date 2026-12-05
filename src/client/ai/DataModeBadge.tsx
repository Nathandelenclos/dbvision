import type { SavedConnection } from "../features/connections/index.ts";

type DataMode = SavedConnection["aiDataMode"];

const labels = {
	schema: "schema only",
	samples: "sample rows",
	results: "query results",
} satisfies Record<DataMode, string>;

export function DataModeBadge({ mode }: { mode: DataMode }) {
	return (
		<span className="inline-flex rounded-full border px-2 py-0.5 text-xs text-foreground">
			AI sees: {labels[mode]}
		</span>
	);
}
