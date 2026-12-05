import { expect, it } from "vitest";
import { executionOrigin } from "./execution.ts";

it.each(["explorer", "sql-editor", "mcp", "assistant", "chat"])(
	"accepts the %s origin",
	(origin) => {
		expect(executionOrigin(origin)).toBe(origin);
	},
);

it("refuses an unknown origin without echoing it", () => {
	expect(() => executionOrigin("unknown")).toThrow(
		/^Invalid execution origin$/,
	);
});
