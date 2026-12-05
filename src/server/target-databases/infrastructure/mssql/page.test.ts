import { expect, it } from "vitest";
import { type PageColumn, pageQuery } from "./page.ts";

const table = { schema: "dbo", name: "order]lines" };
const column = (
	name: string,
	type: string | null = "int",
	keyOrdinal: number | null = null,
): PageColumn => ({ name, type, keyOrdinal });

it("quotes identifiers and keeps filters and pagination in parameters", () => {
	const { text, parameters } = pageQuery(
		table,
		{
			limit: 5,
			offset: 2,
			orderBy: [{ column: "buyer]", direction: "desc" }],
			filters: [
				{ column: "buyer]", operator: "like", value: "O'%" },
				{ column: "count", operator: "lte", value: 9 },
				{ column: "date", operator: "is-null" },
				{ column: "total", operator: "is-not-null" },
			],
		},
		[column("id", "int", 1)],
	);
	expect(text).toBe(
		"SELECT * FROM [dbo].[order]]lines] AS [source] WHERE CAST([buyer]]] AS nvarchar(max)) LIKE @value0 AND [count] <= @value1 AND [date] IS NULL AND [total] IS NOT NULL ORDER BY [source].[buyer]]] DESC OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY",
	);
	expect(parameters).toEqual({ value0: "O'%", value1: 9 });
});

it("uses the primary key in key order and falls back for a keyless table", () => {
	const page = { limit: 1, offset: 0 };
	expect(
		pageQuery(table, page, [
			column("b", "int", 2),
			column("note", "nvarchar"),
			column("a", "int", 1),
		]).text,
	).toContain("ORDER BY [source].[a] ASC, [source].[b] ASC OFFSET");
	expect(pageQuery(table, page, [column("note")]).text).toContain(
		"ORDER BY (SELECT NULL)",
	);
	expect(pageQuery(table, page, []).text).toContain("SELECT * FROM");
});

it("renders exact numbers as text without changing how rows are sorted", () => {
	const { text, exact } = pageQuery(
		table,
		{ limit: 5, offset: 0, orderBy: [{ column: "total", direction: "asc" }] },
		[
			column("id", "int", 1),
			column("total", "decimal"),
			column("cash", "money"),
			column("tip", "smallmoney"),
			column("ratio", "numeric"),
			column("note", "nvarchar"),
		],
	);
	expect(text).toBe(
		"SELECT [source].[id], CONVERT(varchar(64), [source].[total]) AS [total], CONVERT(varchar(64), [source].[cash], 2) AS [cash], CONVERT(varchar(64), [source].[tip], 2) AS [tip], CONVERT(varchar(64), [source].[ratio]) AS [ratio], [source].[note] FROM [dbo].[order]]lines] AS [source] ORDER BY [source].[total] ASC OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY",
	);
	expect([...exact]).toEqual([
		[1, "decimal"],
		[2, "money"],
		[3, "smallmoney"],
		[4, "numeric"],
	]);
});
