import {
	type ChartSpec,
	checkColumns,
	MAX_CHART_ROWS,
} from "../../../../shared/charts/spec.ts";
import type { ToolContext } from "../../../tools/application/index.ts";

export async function renderChart(
	{ connections, userId }: Pick<ToolContext, "connections" | "userId">,
	connectionId: string,
	spec: ChartSpec,
) {
	const result = await connections.runQuery({
		userId,
		connectionId,
		origin: "chat",
		sql: spec.sql,
		maxRows: MAX_CHART_ROWS,
	});
	if (!result)
		return {
			error: { code: "connection-not-found", message: "Connection not found" },
		} as const;
	const { columns, rows, truncated } = result;
	const missingColumn = checkColumns(spec, columns);
	if (missingColumn)
		return {
			error: { code: "unknown-chart-column", message: missingColumn },
		} as const;
	return {
		value: {
			spec,
			columns,
			rows: rows.length > MAX_CHART_ROWS ? rows.slice(0, MAX_CHART_ROWS) : rows,
			truncated: truncated || rows.length > MAX_CHART_ROWS,
		},
	} as const;
}
