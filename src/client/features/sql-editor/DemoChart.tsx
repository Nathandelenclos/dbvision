import type { ResultSet } from "../../../server/target-databases/domain/port.ts";
import { Chart, ChartErrorBoundary } from "../charts/index.ts";
import { demoPresets } from "./demo-presets.ts";

/** Draws the checked-in chart of an example query once its result is in, without an AI call. */
export function DemoChart({
	sql,
	result,
}: {
	sql: string | undefined;
	result: ResultSet | undefined;
}) {
	const chart = demoPresets.find((preset) => preset.sql === sql)?.chart;
	if (!chart || !result) {
		return (
			<p className="text-ui-sm text-muted-foreground">
				Run the “Orders per month” example to see a chart. Chart suggestions
				need an AI key, which the demo does not have.
			</p>
		);
	}
	return (
		<ChartErrorBoundary>
			<Chart
				spec={chart}
				data={result}
				fullSize={{
					label: `View full-size chart of ${chart.title}`,
					description: `${result.rows.length} rows`,
				}}
			/>
		</ChartErrorBoundary>
	);
}
