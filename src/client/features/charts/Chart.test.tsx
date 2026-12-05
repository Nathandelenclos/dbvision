import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Chart } from "./Chart.tsx";

vi.mock("echarts/core", () => ({
	use: vi.fn(),
	init: () => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }),
}));

const spec = {
	type: "bar",
	title: "Sales by day",
	sql: "select day, amount from sales",
	x: "day",
	y: ["amount"],
	aggregation: "none",
} as const;
const data = {
	columns: [
		{ name: "day", kind: "text" },
		{ name: "amount", kind: "number" },
	],
	rows: [["Monday", 4]],
};

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("offers a full-size view by default", async () => {
	render(<Chart spec={spec} data={data} />);
	expect(
		await screen.findByRole("img", { name: "Sales by day" }),
	).toBeDefined();
	expect(
		screen.getByRole("button", { name: "View full-size chart" }),
	).toBeDefined();
});

it("keeps an inline KPI compact by default", async () => {
	render(
		<Chart
			spec={{
				type: "kpi",
				title: "Daily total",
				sql: spec.sql,
				value: "amount",
				aggregation: "sum",
			}}
			data={data}
		/>,
	);
	expect(await screen.findByText("4")).toBeDefined();
	expect(screen.queryByRole("button", { name: /full-size/ })).toBeNull();
});
