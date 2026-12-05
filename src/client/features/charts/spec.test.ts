import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
	chartSpecSchema,
	checkColumns,
	MAX_CHART_ROWS,
} from "../../../shared/charts/spec.ts";

const common = { title: "Sales", sql: "select * from sales" };
const specs = [
	{ type: "bar", x: "month", y: ["sales"], aggregation: "none" },
	{
		type: "line",
		x: "month",
		y: ["sales", "returns"],
		aggregation: "sum",
		series: "region",
	},
	{ type: "area", x: "month", y: ["sales"], aggregation: "avg" },
	{ type: "pie", category: "region", value: "sales", aggregation: "count" },
	{ type: "scatter", x: "sales", y: "returns", series: "region" },
	{ type: "kpi", value: "sales", aggregation: "max", label: "Total" },
] as const;

describe("chart spec", () => {
	it.each(specs)(
		"validates a $type spec and rejects missing and unknown fields",
		(spec) => {
			const input = { ...common, ...spec };
			expect(chartSpecSchema.parse(input)).toEqual(input);
			expect(
				chartSpecSchema.safeParse({ ...input, title: undefined }).success,
			).toBe(false);
			expect(chartSpecSchema.safeParse({ ...input, sql: "" }).success).toBe(
				false,
			);
			expect(
				chartSpecSchema.safeParse({ ...input, formatter: "{a}" }).success,
			).toBe(false);
			const invalidMapping = "x" in spec ? { x: "" } : { value: undefined };
			expect(
				chartSpecSchema.safeParse({ ...input, ...invalidMapping }).success,
			).toBe(false);
		},
	);

	it("rejects unknown types, empty metric lists and unsupported aggregations", () => {
		const input = { ...common, ...specs[0] };
		expect(chartSpecSchema.safeParse({ ...input, type: "radar" }).success).toBe(
			false,
		);
		expect(chartSpecSchema.safeParse({ ...input, y: [] }).success).toBe(false);
		expect(
			chartSpecSchema.safeParse({ ...input, aggregation: "median" }).success,
		).toBe(false);
	});

	it("produces an immutable spec and can describe it as a tool input", () => {
		const spec = chartSpecSchema.parse({ ...common, ...specs[0] });
		if (spec.type !== "bar") throw new Error("Expected a bar spec");
		expect(Object.isFrozen(spec)).toBe(true);
		expect(Object.isFrozen(spec.y)).toBe(true);
		expect(z.toJSONSchema(chartSpecSchema, { io: "input" }).oneOf).toHaveLength(
			6,
		);
		expect(MAX_CHART_ROWS).toBe(50_000);
	});
});

describe("checkColumns", () => {
	it.each(specs)("checks every column mapped by $type", (input) => {
		const spec = chartSpecSchema.parse({ ...common, ...input });
		const columns = ["month", "sales", "returns", "region"].map((name) => ({
			name,
		}));
		expect(checkColumns(spec, columns)).toBeNull();
		const names =
			"x" in input
				? [
						input.x,
						...[input.y].flat(),
						...("series" in input ? [input.series] : []),
					]
				: ["category" in input ? input.category : input.value, input.value];
		for (const name of names) {
			expect(
				checkColumns(
					spec,
					columns.filter((column) => column.name !== name),
				),
			).toContain(`"${name}"`);
		}
	});
});
