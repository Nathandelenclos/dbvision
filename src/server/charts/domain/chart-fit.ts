export type ChartRole = "measure" | "temporal" | "categorical" | "unsupported";

export function chartRole(kind: string): ChartRole {
	switch (kind) {
		case "number":
		case "bigint":
		case "decimal":
			return "measure";
		case "date":
		case "datetime":
		case "time":
			return "temporal";
		case "text":
		case "uuid":
		case "boolean":
			return "categorical";
		default:
			return "unsupported";
	}
}

type ChartMapping =
	| {
			type: "bar" | "line" | "area";
			x: string;
			y: readonly string[];
			series?: string;
			aggregation: string;
	  }
	| { type: "pie"; category: string; value: string; aggregation: string }
	| { type: "scatter"; x: string; y: string; series?: string }
	| { type: "kpi"; value: string; aggregation: string };

/** A key identifies the visualization regardless of its title or the order of its measures. */
export function chartKey(
	mapping: ChartMapping,
	roleOf: (name: string) => ChartRole | undefined,
): string | undefined {
	const scalar = (name: string) => {
		const role = roleOf(name);
		return role !== undefined && role !== "unsupported";
	};
	const measure = (name: string, aggregation: string) =>
		aggregation === "count"
			? roleOf(name) !== undefined
			: roleOf(name) === "measure";
	const { type } = mapping;
	if (type === "kpi") {
		if (measure(mapping.value, mapping.aggregation))
			return JSON.stringify([type, mapping.value, mapping.aggregation]);
		return;
	}
	if (type === "pie") {
		if (scalar(mapping.category) && measure(mapping.value, mapping.aggregation))
			return JSON.stringify([
				type,
				mapping.category,
				mapping.value,
				mapping.aggregation,
			]);
		return;
	}
	if (mapping.series !== undefined && !scalar(mapping.series)) return;

	const x = roleOf(mapping.x);
	if (type === "scatter") {
		if (
			x === "measure" &&
			roleOf(mapping.y) === "measure" &&
			mapping.x !== mapping.y
		)
			return JSON.stringify([type, mapping.x, mapping.y, mapping.series]);
		return;
	}
	if (type === "bar" ? !scalar(mapping.x) : x !== "temporal" && x !== "measure")
		return;
	if (
		new Set(mapping.y).size !== mapping.y.length ||
		!mapping.y.every((name) => measure(name, mapping.aggregation))
	)
		return;
	return JSON.stringify([
		type,
		mapping.x,
		[...mapping.y].sort(),
		mapping.series,
		mapping.aggregation,
	]);
}
