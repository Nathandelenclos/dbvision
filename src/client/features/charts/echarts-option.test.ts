import { describe, expect, it } from "vitest";
import type { ResultSet } from "../../../server/target-databases/domain/port.ts";
import type { ChartSpec } from "../../../shared/charts/spec.ts";
import { toEChartsOption } from "./echarts-option.ts";

const common = { title: "Sales", sql: "select * from sales" };
const theme = { colors: ["#326ce5"], textColor: "#303030" };
const result = {
	columns: ["month", "sales", "returns", "region"].map((name) => ({ name })),
	rows: [
		["Jan", "3.5", 1, "East"],
		["Jan", 8.5, 2, "East"],
		["Jan", null, 2, "East"],
		["Jan", "NaN", 3, "East"],
		["Feb", 13, 5, "West"],
		["Jan", 20, 4, "West"],
	],
} satisfies { columns: { name: string }[]; rows: ResultSet["rows"] };

function chart(spec: ChartSpec, input = result) {
	const output = toEChartsOption(spec, input, theme);
	if (output.kind !== "chart") throw new Error("Expected an ECharts option");
	return output.option;
}

describe("toEChartsOption", () => {
	it.each([
		[
			"none",
			[
				[0, 3.5],
				[0, 8.5],
				[0, "-"],
				[0, "-"],
			],
		],
		["sum", [[0, 12]]],
		["avg", [[0, 6]]],
		["count", [[0, 3]]],
		["min", [[0, 3.5]]],
		["max", [[0, 8.5]]],
	] as const)("maps the %s aggregation", (aggregation, data) => {
		const option = chart({
			...common,
			type: "bar",
			x: "month",
			y: ["sales"],
			series: "region",
			aggregation,
		});
		expect(option.series).toMatchObject([
			{ type: "bar", name: "East", data },
			{ name: "West" },
		]);
	});

	it("groups multiple metrics by series and fills the area below each line", () => {
		const option = chart({
			...common,
			type: "area",
			x: "month",
			y: ["sales", "returns"],
			series: "region",
			aggregation: "sum",
		});
		expect(option.xAxis).toMatchObject({
			type: "category",
			data: ["Jan", "Feb"],
		});
		expect(option.series).toMatchObject([
			{ type: "line", areaStyle: {}, name: "East · sales", data: [[0, 12]] },
			{ name: "East · returns", data: [[0, 8]] },
			{
				name: "West · sales",
				data: [
					[0, 20],
					[1, 13],
				],
			},
			{
				name: "West · returns",
				data: [
					[0, 4],
					[1, 5],
				],
			},
		]);
		expect(option.color).toEqual(theme.colors);
		expect(option.textStyle).toEqual({ color: theme.textColor });
		expect(option.tooltip).toMatchObject({ renderMode: "richText" });
	});

	it("maps a pie to named slices", () => {
		expect(
			chart({
				...common,
				type: "pie",
				category: "region",
				value: "sales",
				aggregation: "sum",
			}).series,
		).toEqual([
			{
				type: "pie",
				data: [
					{ name: "East", value: 12 },
					{ name: "West", value: 33 },
				],
			},
		]);
		expect(
			chart({
				...common,
				type: "pie",
				category: "month",
				value: "sales",
				aggregation: "none",
			}).series,
		).toEqual([
			{
				type: "pie",
				data: [
					{ name: "Jan", value: 3.5 },
					{ name: "Jan", value: 8.5 },
					{ name: "Feb", value: 13 },
					{ name: "Jan", value: 20 },
				],
			},
		]);
	});

	it("maps a scatter plot to numeric coordinate pairs", () => {
		const option = chart({
			...common,
			type: "scatter",
			x: "sales",
			y: "returns",
			series: "region",
		});
		expect(option.xAxis).toMatchObject({ type: "value", name: "sales" });
		expect(option.yAxis).toMatchObject({ type: "value", name: "returns" });
		expect(option.series).toEqual([
			{
				type: "scatter",
				name: "East",
				data: [
					[3.5, 1],
					[8.5, 2],
				],
			},
			{
				type: "scatter",
				name: "West",
				data: [
					[13, 5],
					[20, 4],
				],
			},
		]);
	});

	it("maps a KPI to a card value", () => {
		const spec = {
			...common,
			type: "kpi",
			value: "sales",
			aggregation: "avg",
			label: "Mean",
		} as const;
		expect(toEChartsOption(spec, result, theme)).toEqual({
			kind: "kpi",
			title: "Sales",
			value: 11.25,
			label: "Mean",
		});
		expect(
			toEChartsOption({ ...spec, aggregation: "none" }, result, theme),
		).toMatchObject({ value: 3.5 });
		expect(toEChartsOption(spec, { ...result, rows: [] }, theme)).toMatchObject(
			{ value: null },
		);
		expect(
			toEChartsOption(
				{ ...spec, aggregation: "count" },
				{ ...result, rows: [] },
				theme,
			),
		).toMatchObject({ value: 0 });
	});

	it("reports the missing column before mapping any rows", () => {
		expect(() =>
			chart({ ...common, type: "kpi", value: "unknown", aggregation: "sum" }),
		).toThrow('"unknown"');
	});

	it("maps 100,000 rows and enables bar optimization and line sampling", () => {
		const input = {
			...result,
			rows: Array.from({ length: 100_000 }, (_, i) => [`Day ${i}`, i]),
		};
		const axes = {
			...common,
			x: "month",
			y: ["sales"],
			aggregation: "none",
		} as const;
		const bar = chart({ ...axes, type: "bar" }, input);
		const line = chart({ ...axes, type: "line" }, input);
		expect(bar.series).toMatchObject([{ large: true }]);
		expect(line.series).toMatchObject([
			{ sampling: "lttb", showSymbol: false },
		]);
		expect(bar.series).toMatchObject([{ data: { length: 100_000 } }]);
		expect(line.series).toMatchObject([{ data: { length: 100_000 } }]);
	});
});
