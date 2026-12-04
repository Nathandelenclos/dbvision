import mysql from "mysql2";
import { expect, it } from "vitest";
import { pageQuery } from "./page.ts";

it("quotes names and keeps filter, limit and offset values in prepared parameters", () => {
	const page = pageQuery(
		{ schema: "shop", name: "stock`?" },
		{
			limit: 5,
			offset: 2,
			filters: [
				{ column: "price", operator: "gte", value: 10 },
				{ column: "display`name", operator: "like", value: "John's%" },
				{ column: "deleted_at", operator: "is-null" },
				{ column: "created_at", operator: "is-not-null" },
			],
			orderBy: [
				{ column: "display`name", direction: "desc" },
				{ column: "id", direction: "asc" },
			],
		},
	);
	expect(page.sql).toBe(
		"SELECT * FROM `shop`.`stock``?` WHERE `price` >= ? AND CAST(`display``name` AS CHAR) LIKE ? AND `deleted_at` IS NULL AND `created_at` IS NOT NULL ORDER BY `display``name` DESC, `id` ASC LIMIT ? OFFSET ?",
	);
	expect(page.values).toEqual([
		10,
		"John's%",
		mysql.TypedParameter.LONGLONG.unsigned(6),
		mysql.TypedParameter.LONGLONG.unsigned(2),
	]);
});

it.each([
	{ limit: 0, offset: 0 },
	{ limit: 1, offset: -1 },
	{ limit: Number.MAX_SAFE_INTEGER, offset: 0 },
])("refuses pagination outside supported bounds %o", (page) => {
	expect(() => pageQuery({ schema: "shop", name: "stock" }, page)).toThrow(
		RangeError,
	);
});
