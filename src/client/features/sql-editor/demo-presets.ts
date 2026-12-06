import type { ChartSpec } from "../../../shared/charts/spec.ts";

export type DemoPreset = {
	id: string;
	title: string;
	sql: string;
	/** A checked-in chart over this query's result, drawn without any AI call. */
	chart?: ChartSpec;
};

const ordersPerMonth = `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
  count(*) AS orders
FROM orders
GROUP BY 1
ORDER BY 1`;

/**
 * Reviewed read-only queries over the `shop` sample database (dev/seed/postgres.sql), one click
 * each in the demo editor. Each one is cheap on the seeded data, far inside the 2 s demo timeout.
 */
export const demoPresets: readonly DemoPreset[] = [
	{
		id: "customers",
		title: "Browse customers",
		sql: `SELECT id, name, email, created_at
FROM customers
ORDER BY id
LIMIT 20`,
	},
	{
		id: "orders-per-status",
		title: "Orders per status",
		sql: `SELECT status, count(*) AS orders
FROM orders
GROUP BY status
ORDER BY orders DESC`,
	},
	{
		id: "orders-per-month",
		title: "Orders per month",
		sql: ordersPerMonth,
		chart: {
			type: "bar",
			title: "Orders per month",
			sql: ordersPerMonth,
			x: "month",
			y: ["orders"],
			aggregation: "none",
		},
	},
	{
		id: "top-products",
		title: "Top products by revenue",
		sql: `SELECT p.name, sum(oi.quantity * oi.unit_price) AS revenue
FROM order_items oi
JOIN products p ON p.id = oi.product_id
GROUP BY p.name
ORDER BY revenue DESC
LIMIT 10`,
	},
	{
		id: "revenue-per-category",
		title: "Revenue per category",
		sql: `SELECT c.name AS category, sum(oi.quantity * oi.unit_price) AS revenue
FROM order_items oi
JOIN products p ON p.id = oi.product_id
JOIN categories c ON c.id = p.category_id
GROUP BY c.name
ORDER BY revenue DESC`,
	},
	{
		id: "largest-orders",
		title: "Largest orders",
		sql: `SELECT order_id, customer_id, total
FROM order_totals
ORDER BY total DESC
LIMIT 10`,
	},
];
