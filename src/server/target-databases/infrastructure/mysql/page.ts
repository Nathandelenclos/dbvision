import mysql from "mysql2";
import type { Filter, PageRequest, TableRef } from "../../domain/port.ts";

const comparisons = {
	eq: "=",
	ne: "<>",
	lt: "<",
	lte: "<=",
	gt: ">",
	gte: ">=",
};

function identifier(value: string) {
	return `\`${value.replaceAll("`", "``")}\``;
}

function condition(filter: Filter, values: (string | number | boolean)[]) {
	const column = identifier(filter.column);
	switch (filter.operator) {
		case "is-null":
			return `${column} IS NULL`;
		case "is-not-null":
			return `${column} IS NOT NULL`;
		case "like":
			values.push(filter.value);
			return `CAST(${column} AS CHAR) LIKE ?`;
		default:
			if (!Object.hasOwn(comparisons, filter.operator)) {
				throw new RangeError(`Unknown filter operator: ${filter.operator}`);
			}
			values.push(filter.value);
			return `${column} ${comparisons[filter.operator]} ?`;
	}
}

export function pageQuery(table: TableRef, page: PageRequest) {
	if (
		!Number.isSafeInteger(page.limit) ||
		page.limit < 1 ||
		page.limit >= Number.MAX_SAFE_INTEGER
	) {
		throw new RangeError(
			"limit must be a positive integer with room for one extra row",
		);
	}
	if (!Number.isSafeInteger(page.offset) || page.offset < 0) {
		throw new RangeError("offset must be a non-negative safe integer");
	}
	const values: (string | number | boolean)[] = [];
	const where = (page.filters ?? []).map((filter) => condition(filter, values));
	const orderBy = (page.orderBy ?? []).map(
		(sort) =>
			`${identifier(sort.column)} ${sort.direction === "desc" ? "DESC" : "ASC"}`,
	);
	const sql = [
		`SELECT * FROM ${identifier(table.schema)}.${identifier(table.name)}`,
		where.length ? `WHERE ${where.join(" AND ")}` : "",
		orderBy.length ? `ORDER BY ${orderBy.join(", ")}` : "",
		"LIMIT ? OFFSET ?",
	]
		.filter(Boolean)
		.join(" ");
	return {
		sql,
		values: [
			...values,
			mysql.TypedParameter.LONGLONG.unsigned(page.limit + 1),
			mysql.TypedParameter.LONGLONG.unsigned(page.offset),
		],
	};
}
