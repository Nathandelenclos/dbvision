import { expect, it } from "vitest";
import { selectSchemaContext } from "./schema-context.ts";

const table = (name: string) => ({
	name,
	columns: [{ name: "id", type: "integer", default: "private default" }],
	primaryKey: ["id"],
	foreignKeys: [],
});

it("keeps all small-schema tables and projects only the prompt fields", () => {
	const account = table("account");
	expect(
		selectSchemaContext("anything", [{ name: "public", tables: [account] }]),
	).toEqual([
		{
			schema: "public",
			name: "account",
			columns: [{ name: "id", type: "integer" }],
			primaryKey: ["id"],
			foreignKeys: [],
		},
	]);
});

it("ranks column and table matches with their schema-qualified foreign targets", () => {
	const references = { schema: "billing", table: "account", columns: ["id"] };
	const selected = selectSchemaContext("show invoices by delivery date", [
		{
			name: "public",
			tables: [
				...Array.from({ length: 50 }, (_, index) =>
					table(`unrelated_${index}`),
				),
				table("account"),
				{
					...table("shipments"),
					columns: [{ name: "deliveryDate", type: "date" }],
				},
				{
					...table("invoices"),
					foreignKeys: [{ columns: ["account_id"], references }],
				},
			],
		},
		{ name: "billing", tables: [table("account")] },
	]);

	expect(selected).toHaveLength(50);
	expect(
		selected.slice(0, 3).map(({ schema, name }) => [schema, name]),
	).toEqual([
		["public", "shipments"],
		["public", "invoices"],
		["billing", "account"],
	]);
	expect(selected[1]?.foreignKeys).toEqual([
		{ columns: ["account_id"], references },
	]);
});
