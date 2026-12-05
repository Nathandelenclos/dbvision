import { expect, it } from "vitest";
import { pageQuery } from "./page.ts";

const table = { schema: "dbo", name: "order]lines" };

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
		["id"],
	);
	expect(text).toBe(
		"SELECT * FROM [dbo].[order]]lines] WHERE CAST([buyer]]] AS nvarchar(max)) LIKE @value0 AND [count] <= @value1 AND [date] IS NULL AND [total] IS NOT NULL ORDER BY [buyer]]] DESC OFFSET @offset ROWS FETCH NEXT @count ROWS ONLY",
	);
	expect(parameters).toEqual({ value0: "O'%", value1: 9 });
});

it("uses the primary key in key order and falls back for a keyless table", () => {
	const page = { limit: 1, offset: 0 };
	expect(pageQuery(table, page, ["a", "b"]).text).toContain(
		"ORDER BY [a] ASC, [b] ASC OFFSET",
	);
	expect(pageQuery(table, page, []).text).toContain("ORDER BY (SELECT NULL)");
});
