import type { EChartsOption, SeriesOption } from "echarts";
import type { Value } from "../../../server/target-databases/domain/port.ts";
import { type ChartSpec, checkColumns } from "../../../shared/charts/spec.ts";

type ChartResult = {
	columns: readonly { name: string }[];
	rows: readonly (readonly Value[])[];
};

type ChartTheme = { colors: readonly string[]; textColor: string };

type ChartOutput =
	| { kind: "chart"; option: EChartsOption }
	| { kind: "kpi"; title: string; value: number | null; label?: string };

type Aggregation = Extract<ChartSpec, { type: "kpi" }>["aggregation"];
type ChartRows = ChartResult["rows"];

const largeSeriesThreshold = 2000;

function numericValue(value: Value | undefined): number | null {
	if (typeof value === "string" && value.trim() !== "") value = Number(value);
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function categoryLabel(value: Value | undefined): string {
	if (value === undefined || value === null) return "NULL";
	return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function aggregate(
	rows: ChartRows,
	index: number,
	aggregation: Aggregation,
): number | null {
	// A KPI without aggregation represents the first result row.
	if (aggregation === "none") return numericValue(rows[0]?.[index]);

	let total = 0;
	let count = 0;
	let extreme = aggregation === "min" ? Infinity : -Infinity;
	for (const row of rows) {
		const value = row[index];
		if (aggregation === "count") {
			if (value !== null && value !== undefined) count++;
			continue;
		}
		const number = numericValue(value);
		if (number === null) continue;
		count++;
		if (aggregation === "min") extreme = Math.min(extreme, number);
		else if (aggregation === "max") extreme = Math.max(extreme, number);
		else total += number;
	}
	if (aggregation === "count") return count;
	if (count === 0) return null;
	if (aggregation === "min" || aggregation === "max") return extreme;
	return numericValue(aggregation === "avg" ? total / count : total);
}

export function toEChartsOption(
	spec: ChartSpec,
	result: ChartResult,
	theme: ChartTheme,
): ChartOutput {
	const error = checkColumns(spec, result.columns);
	if (error) throw new Error(error);
	const columnIndex = (name: string) =>
		result.columns.findIndex((column) => column.name === name);
	const { rows } = result;

	if (spec.type === "kpi") {
		return {
			kind: "kpi",
			title: spec.title,
			value: aggregate(rows, columnIndex(spec.value), spec.aggregation),
			label: spec.label,
		};
	}

	const option: EChartsOption = {
		title: { text: spec.title, textStyle: { color: theme.textColor } },
		color: [...theme.colors],
		textStyle: { color: theme.textColor },
		tooltip: { renderMode: "richText" },
	};
	if (spec.type === "pie") {
		const category = columnIndex(spec.category);
		const value = columnIndex(spec.value);
		const slices =
			spec.aggregation === "none"
				? rows.map((row) => ({
						name: categoryLabel(row[category]),
						value: numericValue(row[value]),
					}))
				: Array.from(
						Map.groupBy(rows, (row) => categoryLabel(row[category])),
						([name, group]) => ({
							name,
							value: aggregate(group, value, spec.aggregation),
						}),
					);
		option.series = [
			{
				type: "pie",
				data: slices.flatMap(({ name, value }) =>
					value === null ? [] : [{ name, value }],
				),
			},
		];
		return { kind: "chart", option };
	}

	const seriesIndex =
		spec.series === undefined ? undefined : columnIndex(spec.series);
	const groups: ReadonlyMap<string | undefined, ChartRows> =
		seriesIndex === undefined
			? new Map([[undefined, rows]])
			: Map.groupBy(rows, (row) => categoryLabel(row[seriesIndex]));
	const x = columnIndex(spec.x);
	if (spec.type === "scatter") {
		const y = columnIndex(spec.y);
		option.xAxis = { type: "value", name: spec.x };
		option.yAxis = { type: "value", name: spec.y };
		option.series = Array.from(groups, ([name, group]) => ({
			type: "scatter",
			name,
			data: group.flatMap((row) => {
				const horizontal = numericValue(row[x]);
				const vertical = numericValue(row[y]);
				return horizontal === null || vertical === null
					? []
					: [[horizontal, vertical]];
			}),
		}));
	} else {
		const categories = new Map<string, number>();
		for (const row of rows) {
			const label = categoryLabel(row[x]);
			if (!categories.has(label)) categories.set(label, categories.size);
		}
		option.xAxis = {
			type: "category",
			name: spec.x,
			data: [...categories.keys()],
		};
		option.yAxis = { type: "value" };
		const metrics = spec.y.map((name) => ({ name, index: columnIndex(name) }));
		const series: SeriesOption[] = [];
		for (const [group, groupRows] of groups) {
			const categoryIndex = (row: ChartRows[number]) =>
				categories.get(categoryLabel(row[x])) ?? 0;
			const buckets =
				spec.aggregation === "none"
					? undefined
					: Array.from(Map.groupBy(groupRows, categoryIndex));
			for (const metric of metrics) {
				const name =
					group === undefined
						? metric.name
						: metrics.length === 1
							? group
							: `${group} · ${metric.name}`;
				const data: [number, number | "-"][] = buckets
					? buckets.map(([category, rows]) => [
							category,
							aggregate(rows, metric.index, spec.aggregation) ?? "-",
						])
					: groupRows.map((row) => [
							categoryIndex(row),
							numericValue(row[metric.index]) ?? "-",
						]);
				const large = data.length >= largeSeriesThreshold;
				if (spec.type === "bar") {
					series.push({ type: "bar", name, data, large });
				} else {
					// A grouped line follows the shared axis order even when its rows arrive out of order.
					data.sort(([left], [right]) => left - right);
					series.push({
						type: "line",
						name,
						data,
						...(spec.type === "area" && { areaStyle: {} }),
						...(large && { sampling: "lttb", showSymbol: false }),
					});
				}
			}
		}
		option.series = series;
	}
	if (option.series.length > 1) option.legend = { type: "scroll" };
	return { kind: "chart", option };
}
