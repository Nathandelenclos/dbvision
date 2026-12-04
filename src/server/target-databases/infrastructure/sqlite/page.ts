import { DriverError } from "../../domain/errors.ts";
import type { Filter, PageRequest, TableRef } from "../../domain/port.ts";

const comparisons = {
	eq: "=",
	ne: "<>",
	lt: "<",
	lte: "<=",
	gt: ">",
	gte: ">=",
} as const;

function identifier(value: string) {
	if (value.includes("\0"))
		throw new DriverError("syntax", "A SQLite identifier cannot contain NUL.");
	return `"${value.replaceAll('"', '""')}"`;
}

export function pageQuery(table: TableRef, page: PageRequest) {
	const values: (string | number)[] = [];
	const parameter = (value: string | number | boolean) => {
		values.push(typeof value === "boolean" ? Number(value) : value);
		return "?";
	};
	const condition = (filter: Filter) => {
		const column = identifier(filter.column);
		switch (filter.operator) {
			case "is-null":
				return `${column} IS NULL`;
			case "is-not-null":
				return `${column} IS NOT NULL`;
			case "like":
				return `CAST(${column} AS TEXT) LIKE ${parameter(filter.value)}`;
			default:
				if (!Object.hasOwn(comparisons, filter.operator))
					throw new DriverError("syntax", "Unknown SQLite filter operator.");
				return `${column} ${comparisons[filter.operator]} ${parameter(filter.value)}`;
		}
	};
	const where = (page.filters ?? []).map(condition);
	const order = (page.orderBy ?? []).map(
		(sort) =>
			`${identifier(sort.column)} ${sort.direction === "desc" ? "DESC" : "ASC"}`,
	);
	const text = [
		`SELECT * FROM ${identifier(table.schema)}.${identifier(table.name)}`,
		where.length ? `WHERE ${where.join(" AND ")}` : "",
		order.length ? `ORDER BY ${order.join(", ")}` : "",
		`LIMIT ${parameter(page.limit + 1)} OFFSET ${parameter(page.offset)}`,
	]
		.filter(Boolean)
		.join(" ");
	return { text, values };
}
