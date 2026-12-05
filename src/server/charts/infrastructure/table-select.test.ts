import { expect, it } from "vitest";
import { selectTable } from "./table-select.ts";

const select = (qualified: string) => `SELECT * FROM ${qualified}`;

it.each([
	["postgres", '"public"."sales"'],
	["sqlite", '"public"."sales"'],
	["mysql", "`public`.`sales`"],
	["mssql", "[public].[sales]"],
] as const)("quotes both parts of a %s name", (engine, qualified) => {
	expect(selectTable(engine, { schema: "public", name: "sales" })).toBe(
		select(qualified),
	);
});

// Every character but the engine's own closing quote is literal: dots, the quotes of other
// engines, semicolons and comment markers. The closing quote is doubled.
it.each([
	["postgres", '"a""; DROP TABLE t; --"."b.c`]"'],
	["sqlite", '"a""; DROP TABLE t; --"."b.c`]"'],
	["mysql", '`a"; DROP TABLE t; --`.`b.c``]`'],
	["mssql", '[a"; DROP TABLE t; --].[b.c`]]]'],
] as const)(
	"keeps a hostile %s name inside its quotes",
	(engine, qualified) => {
		expect(
			selectTable(engine, { schema: 'a"; DROP TABLE t; --', name: "b.c`]" }),
		).toBe(select(qualified));
	},
);

it.each([
	["postgres", '"""".""""', '"'],
	["sqlite", '"""".""""', '"'],
	["mysql", "````.````", "`"],
	["mssql", "[]]].[]]]", "]"],
] as const)(
	"doubles a lone closing quote in %s, so it cannot end the identifier",
	(engine, qualified, quote) => {
		expect(selectTable(engine, { schema: quote, name: quote })).toBe(
			select(qualified),
		);
	},
);

it("passes Unicode and very long names through unchanged", () => {
	const name = `日本語_é_${"n".repeat(5_000)}`;
	expect(selectTable("postgres", { schema: "公開", name })).toBe(
		select(`"公開"."${name}"`),
	);
});
