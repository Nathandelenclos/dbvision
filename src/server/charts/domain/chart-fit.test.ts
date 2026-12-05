import { expect, it } from "vitest";
import { type ChartRole, chartKey, chartRole } from "./chart-fit.ts";

it.each([
	["number", "measure"],
	["bigint", "measure"],
	["decimal", "measure"],
	["date", "temporal"],
	["datetime", "temporal"],
	["time", "temporal"],
	["text", "categorical"],
	["uuid", "categorical"],
	["boolean", "categorical"],
	["json", "unsupported"],
	["binary", "unsupported"],
	["other", "unsupported"],
	["unheard-of", "unsupported"],
] as const)("classifies a %s column as %s", (kind, role) => {
	expect(chartRole(kind)).toBe(role);
});

const roles: Record<string, ChartRole> = {
	category: "categorical",
	region: "categorical",
	amount: "measure",
	units: "measure",
	sold_at: "temporal",
	payload: "unsupported",
};
const roleOf = (name: string) => roles[name];
const key = (mapping: Parameters<typeof chartKey>[0]) =>
	chartKey(mapping, roleOf);

it.each(["bar", "line", "area"] as const)(
	"%s: ignores the order of its measures and its title",
	(type) => {
		const x = type === "bar" ? "category" : "sold_at";
		expect(key({ type, x, y: ["amount", "units"], aggregation: "sum" })).toBe(
			key({ type, x, y: ["units", "amount"], aggregation: "sum" }),
		);
	},
);

it.each([
	["bar", { x: "category", y: ["amount"] }, true],
	["bar", { x: "sold_at", y: ["amount"] }, true],
	["bar", { x: "payload", y: ["amount"] }, false],
	["bar", { x: "ghost", y: ["amount"] }, false],
	["line", { x: "sold_at", y: ["amount"] }, true],
	["line", { x: "units", y: ["amount"] }, true],
	["line", { x: "category", y: ["amount"] }, false],
	["area", { x: "category", y: ["amount"] }, false],
	["area", { x: "sold_at", y: ["category"] }, false],
	["area", { x: "sold_at", y: ["amount", "amount"] }, false],
	["bar", { x: "category", y: ["amount"], series: "payload" }, false],
	["bar", { x: "category", y: ["amount"], series: "region" }, true],
] as const)("%s %j fits: %s", (type, axes, fits) => {
	expect(key({ type, ...axes, aggregation: "sum" }) !== undefined).toBe(fits);
});

it("counts any known column but sums only measures", () => {
	expect(
		key({ type: "bar", x: "category", y: ["payload"], aggregation: "count" }),
	).toBeDefined();
	expect(
		key({ type: "bar", x: "category", y: ["ghost"], aggregation: "count" }),
	).toBeUndefined();
	expect(
		key({ type: "bar", x: "category", y: ["region"], aggregation: "sum" }),
	).toBeUndefined();
});

it("requires a scalar category and a measure for a pie", () => {
	const pie = { type: "pie", category: "category", value: "amount" } as const;
	expect(key({ ...pie, aggregation: "sum" })).toBeDefined();
	expect(
		key({ ...pie, category: "payload", aggregation: "sum" }),
	).toBeUndefined();
	expect(key({ ...pie, value: "region", aggregation: "sum" })).toBeUndefined();
	expect(key({ ...pie, value: "region", aggregation: "count" })).toBeDefined();
});

it("requires two distinct numeric axes for a scatter", () => {
	const scatter = { type: "scatter", x: "amount", y: "units" } as const;
	expect(key(scatter)).toBeDefined();
	expect(key({ ...scatter, y: "amount" })).toBeUndefined();
	expect(key({ ...scatter, y: "category" })).toBeUndefined();
	expect(key({ ...scatter, x: "sold_at" })).toBeUndefined();
	expect(key({ ...scatter, series: "payload" })).toBeUndefined();
	expect(key({ ...scatter, series: "region" })).not.toBe(key(scatter));
});

it("requires a measure for a kpi, or any known column to count", () => {
	const kpi = { type: "kpi", value: "amount", aggregation: "avg" } as const;
	expect(key(kpi)).toBeDefined();
	expect(key({ ...kpi, value: "category" })).toBeUndefined();
	expect(
		key({ ...kpi, value: "category", aggregation: "count" }),
	).toBeDefined();
	expect(key({ ...kpi, value: "ghost", aggregation: "count" })).toBeUndefined();
});

it("tells apart aggregations, series and chart types", () => {
	const bar = { type: "bar", x: "category", y: ["amount"] } as const;
	const keys = [
		key({ ...bar, aggregation: "sum" }),
		key({ ...bar, aggregation: "avg" }),
		key({ ...bar, aggregation: "sum", series: "region" }),
		key({ ...bar, type: "area", x: "sold_at", aggregation: "sum" }),
		key({ ...bar, type: "line", x: "sold_at", aggregation: "sum" }),
	];
	expect(new Set(keys).size).toBe(keys.length);
});
