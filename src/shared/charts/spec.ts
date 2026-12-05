import { z } from "zod";

export const MAX_CHART_ROWS = 50_000;

const column = z.string().min(1);
const aggregation = z.enum(["none", "sum", "avg", "count", "min", "max"]);
const common = {
	title: z.string().min(1),
	sql: z.string().min(1),
};
const axes = {
	...common,
	x: column,
	y: z.array(column).min(1).readonly(),
	series: column.optional(),
	aggregation,
};

export const chartSpecSchema = z
	.discriminatedUnion("type", [
		z.strictObject({ ...axes, type: z.literal("bar") }),
		z.strictObject({ ...axes, type: z.literal("line") }),
		z.strictObject({ ...axes, type: z.literal("area") }),
		z.strictObject({
			...common,
			type: z.literal("pie"),
			category: column,
			value: column,
			aggregation,
		}),
		z.strictObject({
			...common,
			type: z.literal("scatter"),
			x: column,
			y: column,
			series: column.optional(),
		}),
		z.strictObject({
			...common,
			type: z.literal("kpi"),
			value: column,
			aggregation,
			label: z.string().min(1).optional(),
		}),
	])
	.readonly();

export type ChartSpec = z.infer<typeof chartSpecSchema>;

export function checkColumns(
	spec: ChartSpec,
	resultColumns: readonly { name: string }[],
): string | null {
	let mapped: readonly string[];
	switch (spec.type) {
		case "pie":
			mapped = [spec.category, spec.value];
			break;
		case "kpi":
			mapped = [spec.value];
			break;
		case "scatter":
			mapped = [spec.x, spec.y, ...(spec.series ? [spec.series] : [])];
			break;
		default:
			mapped = [spec.x, ...spec.y, ...(spec.series ? [spec.series] : [])];
	}
	const missing = mapped.find(
		(name) => !resultColumns.some((column) => column.name === name),
	);
	return missing === undefined
		? null
		: `Chart column "${missing}" is missing from the query result.`;
}
