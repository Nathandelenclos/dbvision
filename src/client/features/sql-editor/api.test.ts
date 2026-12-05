import { expect, it } from "vitest";
import { queryLimits as server } from "../../../server/query/application/limits.ts";
import { queryLimits } from "./api.ts";

it("mirrors the bounds the query endpoint enforces", () => {
	for (const field of ["maxRows", "timeoutMs"] as const) {
		expect(queryLimits[field]).toEqual({
			min: server[field].min,
			max: server[field].max,
			defaultValue: server[field].default,
		});
	}
});
