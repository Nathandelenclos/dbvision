import { describe, expect, it } from "vitest";
import { pageQuery } from "./page.ts";

const orders = { schema: "public", name: "orders" };

describe("pageQuery", () => {
	it("reads one row past the page to know whether more follow", () => {
		expect(pageQuery(orders, { limit: 10, offset: 20 })).toEqual({
			text: 'SELECT * FROM "public"."orders" LIMIT $1 OFFSET $2',
			values: [11, 20],
		});
	});

	it("quotes identifiers, doubling their quotes", () => {
		const { text } = pageQuery(
			{ schema: 'odd"schema', name: "Order Items" },
			{
				limit: 1,
				offset: 0,
				orderBy: [{ column: 'a"; DROP', direction: "asc" }],
			},
		);

		expect(text).toBe(
			'SELECT * FROM "odd""schema"."Order Items" ORDER BY "a""; DROP" ASC LIMIT $1 OFFSET $2',
		);
	});

	it("sorts by several columns in order", () => {
		const { text } = pageQuery(orders, {
			limit: 1,
			offset: 0,
			orderBy: [
				{ column: "status", direction: "desc" },
				{ column: "id", direction: "asc" },
			],
		});

		expect(text).toContain('ORDER BY "status" DESC, "id" ASC');
	});

	it("passes filter values as parameters and combines filters with AND", () => {
		const query = pageQuery(orders, {
			limit: 5,
			offset: 0,
			filters: [
				{ column: "status", operator: "eq", value: "paid" },
				{ column: "id", operator: "lte", value: 10 },
				{ column: "status", operator: "like", value: "pa%" },
				{ column: "created_at", operator: "is-not-null" },
				{ column: "customer_id", operator: "is-null" },
			],
		});

		expect(query).toEqual({
			text:
				'SELECT * FROM "public"."orders" WHERE "status" = $1 AND "id" <= $2' +
				' AND "status"::text LIKE $3 AND "created_at" IS NOT NULL' +
				' AND "customer_id" IS NULL LIMIT $4 OFFSET $5',
			values: ["paid", 10, "pa%", 6, 0],
		});
	});

	it.each([
		["eq", "="],
		["ne", "<>"],
		["lt", "<"],
		["lte", "<="],
		["gt", ">"],
		["gte", ">="],
	] as const)("maps the %s operator to %s", (operator, sql) => {
		const { text } = pageQuery(orders, {
			limit: 1,
			offset: 0,
			filters: [{ column: "id", operator, value: 1 }],
		});

		expect(text).toContain(`WHERE "id" ${sql} $1`);
	});

	it("refuses an operator outside the port's list", () => {
		const filters = [{ column: "id", operator: "toString", value: 1 }];

		expect(() =>
			pageQuery(orders, { limit: 1, offset: 0, filters } as never),
		).toThrow(RangeError);
	});
});
