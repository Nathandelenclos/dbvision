import { expect, it } from "vitest";
import { foreignKeyFilters } from "./foreign-key-link.tsx";
import { validateRowSearch } from "./row-search.ts";

it("keeps typed URL values and rejects malformed or oversized filter lists", () => {
	const filters = [
		{ column: "name", operator: "like", value: "% ' quote" },
		{ column: "count", operator: "eq", value: 3 },
		{ column: "active", operator: "eq", value: false },
		{ column: "expired", operator: "is-null" },
	];
	expect(validateRowSearch({ filters })).toEqual({ sort: undefined, filters });
	expect(
		validateRowSearch({
			filters: Array.from({ length: 17 }, () => filters[0]),
			sort: { column: "id", direction: "sideways" },
		}),
	).toEqual({ sort: undefined, filters: undefined });
	expect(
		validateRowSearch({
			filters: [{ column: "name", operator: "like", value: false }],
		}).filters,
	).toBeUndefined();
});

it("builds a composite key link only when every referenced value is available", () => {
	const key = {
		name: "owner_fk",
		columns: ["tenant", "owner"],
		references: {
			schema: "reports",
			table: "owners",
			columns: ["tenant_id", "id"],
		},
	};
	const columns = [{ name: "owner" }, { name: "tenant" }] as const;
	expect(foreignKeyFilters(key, columns, ["9007199254740993", 42])).toEqual([
		{ column: "tenant_id", operator: "eq", value: 42 },
		{ column: "id", operator: "eq", value: "9007199254740993" },
	]);
	expect(foreignKeyFilters(key, columns, [null, 42])).toBeUndefined();
	expect(foreignKeyFilters(key, columns, [{ id: 1 }, 42])).toBeUndefined();
	expect(foreignKeyFilters(key, [columns[0]], ["1"])).toBeUndefined();
});
