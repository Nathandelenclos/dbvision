import { expect, it } from "vitest";
import { errorWords, rowsSentToModel, stepLabel } from "./steps.ts";

it("names the tools in words and spells out unknown ones", () => {
	expect(stepLabel("describe_table")).toBe("Read schema");
	expect(stepLabel("run_query")).toBe("Ran query");
	expect(stepLabel("future_tool")).toBe("future tool");
});

it("explains error codes and spells out unknown ones", () => {
	expect(errorWords("table-not-found")).toBe("The table was not found.");
	expect(errorWords("query-timeout")).toBe("Query timeout.");
});

it("counts the rows the model received from the data mode", () => {
	const steps = [
		{ name: "describe_table" },
		{ name: "sample_rows", rowCount: 50 },
		{ name: "run_query", rowCount: 30 },
		{ name: "run_query", errorCode: "syntax" },
		{ name: "render_chart", rowCount: 99 },
	];
	expect(rowsSentToModel("schema", steps)).toBe(0);
	expect(rowsSentToModel("samples", steps)).toBe(40);
	expect(rowsSentToModel("results", steps)).toBe(50);
});
