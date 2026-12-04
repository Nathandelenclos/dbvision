import pg from "pg";
import type { Filter, PageRequest, TableRef } from "../../domain/port.ts";

const comparisons = {
	eq: "=",
	ne: "<>",
	lt: "<",
	lte: "<=",
	gt: ">",
	gte: ">=",
} as const;

/**
 * Builds the SELECT for one page. Identifiers are quoted and values are parameters, so no
 * text from the request reaches the SQL unescaped. Reads `limit + 1` rows to detect a next page.
 */
export function pageQuery(
	table: TableRef,
	page: PageRequest,
): { text: string; values: unknown[] } {
	const values: unknown[] = [];
	const parameter = (value: unknown) => {
		values.push(value);
		return `$${values.length}`;
	};
	const where = (page.filters ?? []).map((filter) =>
		condition(filter, parameter),
	);
	const orderBy = (page.orderBy ?? []).map(
		(sort) =>
			`${pg.escapeIdentifier(sort.column)} ${sort.direction === "desc" ? "DESC" : "ASC"}`,
	);
	const text = [
		`SELECT * FROM ${pg.escapeIdentifier(table.schema)}.${pg.escapeIdentifier(table.name)}`,
		where.length > 0 ? `WHERE ${where.join(" AND ")}` : "",
		orderBy.length > 0 ? `ORDER BY ${orderBy.join(", ")}` : "",
		`LIMIT ${parameter(page.limit + 1)} OFFSET ${parameter(page.offset)}`,
	]
		.filter((part) => part !== "")
		.join(" ");
	return { text, values };
}

function condition(
	filter: Filter,
	parameter: (value: unknown) => string,
): string {
	const column = pg.escapeIdentifier(filter.column);
	switch (filter.operator) {
		case "is-null":
			return `${column} IS NULL`;
		case "is-not-null":
			return `${column} IS NOT NULL`;
		case "like":
			return `${column}::text LIKE ${parameter(filter.value)}`;
		default:
			// The type rules out other operators; requests are parsed at runtime, so check anyway.
			if (!Object.hasOwn(comparisons, filter.operator)) {
				throw new RangeError(`Unknown filter operator: ${filter.operator}`);
			}
			return `${column} ${comparisons[filter.operator]} ${parameter(filter.value)}`;
	}
}
