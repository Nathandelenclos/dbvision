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

export type PageColumn = {
	name: string;
	type: string | null;
	keyOrdinal: number | null;
};

// Tedious decodes decimals as binary64, so the server renders them as text instead.
// Style 2 keeps the four digits of money, which varchar would round to two.
const exactTypes = new Map([
	["decimal", ""],
	["numeric", ""],
	["money", ", 2"],
	["smallmoney", ", 2"],
]);
// Qualified references in ORDER BY name the table column, not the converted output column.
const source = identifier("source");

export function pageQuery(
	table: TableRef,
	page: PageRequest,
	columns: PageColumn[],
) {
	const primaryKey = columns
		.filter(({ keyOrdinal }) => keyOrdinal !== null)
		.sort((a, b) => (a.keyOrdinal ?? 0) - (b.keyOrdinal ?? 0))
		.map(({ name }) => name);
	const exact = new Map<number, string>();
	const select = columns.some(({ type }) => exactTypes.has(type ?? ""))
		? columns
				.map(({ name, type }, index) => {
					const style = exactTypes.get(type ?? "");
					if (style === undefined) return `${source}.${identifier(name)}`;
					exact.set(index, type as string);
					return `CONVERT(varchar(64), ${source}.${identifier(name)}${style}) AS ${identifier(name)}`;
				})
				.join(", ")
		: "*";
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
			`${source}.${identifier(column)} ${direction === "desc" ? "DESC" : "ASC"}`,
	);
	const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
	const sort = order.length ? order.join(", ") : "(SELECT NULL)";
	return {
		text: `SELECT ${select} FROM ${qualifiedName(table)} AS ${source}${where} ORDER BY ${sort} OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY`,
		parameters,
		exact,
	};
}
