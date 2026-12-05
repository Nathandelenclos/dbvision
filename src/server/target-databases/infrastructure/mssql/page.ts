import type { PageRequest, TableRef } from "../../domain/port.ts";

const comparisons = {
	eq: "=",
	ne: "<>",
	lt: "<",
	lte: "<=",
	gt: ">",
	gte: ">=",
};

function identifier(value: string) {
	return `[${value.replaceAll("]", "]]")}]`;
}

export function qualifiedName(table: TableRef) {
	return `${identifier(table.schema)}.${identifier(table.name)}`;
}

export function pageQuery(
	table: TableRef,
	page: PageRequest,
	primaryKey: string[],
) {
	const parameters: Record<string, string | number | boolean> = {};
	const clauses = (page.filters ?? []).map((filter, index) => {
		const column = identifier(filter.column);
		switch (filter.operator) {
			case "is-null":
				return `${column} IS NULL`;
			case "is-not-null":
				return `${column} IS NOT NULL`;
			case "like": {
				const parameter = `value${index}`;
				parameters[parameter] = filter.value;
				return `CAST(${column} AS nvarchar(max)) LIKE @${parameter}`;
			}
			default: {
				if (!Object.hasOwn(comparisons, filter.operator)) {
					throw new RangeError("Unknown SQL Server filter operator");
				}
				const parameter = `value${index}`;
				parameters[parameter] = filter.value;
				return `${column} ${comparisons[filter.operator]} @${parameter}`;
			}
		}
	});
	const sorts = page.orderBy?.length
		? page.orderBy
		: primaryKey.map((column) => ({ column, direction: "asc" }));
	const order = sorts.map(
		({ column, direction }) =>
			`${identifier(column)} ${direction === "desc" ? "DESC" : "ASC"}`,
	);
	const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
	const sort = order.length ? order.join(", ") : "(SELECT NULL)";
	return {
		text: `SELECT * FROM ${qualifiedName(table)}${where} ORDER BY ${sort} OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY`,
		parameters,
	};
}
