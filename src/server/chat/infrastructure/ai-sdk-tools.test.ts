import { assert, expect, it, vi } from "vitest";
import { MAX_CHART_ROWS } from "../../../shared/charts/spec.ts";
import type { AiDataMode } from "../../connections/application/index.ts";
import type { ResultSet } from "../../target-databases/domain/port.ts";
import type { ToolConnections } from "../../tools/application/index.ts";
import { aiSdkTools } from "./ai-sdk-tools.ts";

const result: ResultSet = {
	columns: [{ name: "label", type: "text", kind: "text" }],
	rows: Array.from({ length: 25 }, (_, i) => [`secret-${i}`]),
	truncated: false,
};
const sql = "SELECT label FROM items";
const chartSpec = {
	type: "kpi",
	title: "Items",
	sql,
	value: "label",
	aggregation: "count",
};
const modelCall = { toolCallId: "call-1", messages: [] } as never;

function chat(mode: AiDataMode | undefined) {
	const sampleRows = vi.fn(async () => result);
	const runQuery = vi.fn(async () => result);
	const connections: ToolConnections = {
		list: async () => [],
		aiDataMode: async () => mode,
		listTables: async () => [],
		describeTable: async () => null,
		sampleRows,
		runQuery,
	};
	const tools = aiSdkTools({ userId: "u1", origin: "chat", connections }, "c1");
	const named = (name: string) => {
		const found = tools[name];
		assert(found?.execute && found.toModelOutput);
		return {
			execute: async (input: unknown) => found.execute?.(input, modelCall),
			toModelOutput: async (output: unknown) =>
				found.toModelOutput?.({
					toolCallId: "call-1",
					input: {},
					output,
				} as never),
		};
	};
	return { named, sampleRows, runQuery };
}

const rowsOutput = { ok: true, value: result };

it("sends only the columns and row count to the model for a schema-only connection", async () => {
	const output = await chat("schema")
		.named("run_query")
		.toModelOutput(rowsOutput);
	assert(output?.type === "text");
	expect(output.value).not.toContain("secret-");
	expect(JSON.parse(output.value)).toEqual({
		ok: true,
		value: { columns: result.columns, rowCount: 25, truncated: false },
	});
});

it.each(["run_query", "sample_rows"])(
	"sends at most twenty rows of %s to the model when the connection shares samples",
	async (name) => {
		const output = await chat("samples").named(name).toModelOutput(rowsOutput);
		assert(output?.type === "text");
		const { value } = JSON.parse(output.value);
		expect(value.rows).toHaveLength(20);
		expect(value.truncated).toBe(true);
		expect(output.value).not.toContain("secret-20");
	},
);

it("sends every row of a query to the model when the connection shares results", async () => {
	const output = await chat("results")
		.named("run_query")
		.toModelOutput(rowsOutput);
	assert(output?.type === "text");
	expect(JSON.parse(output.value).value.rows).toHaveLength(25);
});

it("sends no row to the model when the connection is gone after the read", async () => {
	const output = await chat(undefined)
		.named("run_query")
		.toModelOutput(rowsOutput);
	expect(output).toEqual({ type: "error-text", value: "Connection not found" });
});

it("refuses to sample rows from a schema-only connection without reading the target", async () => {
	const { named, sampleRows } = chat("schema");
	await expect(
		named("sample_rows").execute({
			connectionId: "c1",
			schema: "public",
			table: "items",
		}),
	).rejects.toThrow(/^data-mode-forbids-rows: /);
	expect(sampleRows).not.toHaveBeenCalled();
});

it("hides an unexpected tool failure from the model, the stream and the log", async () => {
	using warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const { named, runQuery } = chat("results");
	runQuery.mockRejectedValueOnce(new Error("invalid input syntax: secret-7"));

	const failure = await named("run_query")
		.execute({ connectionId: "c1", sql })
		.catch((error: Error) => error);

	expect(failure).toMatchObject({
		message: "tool-failed: The tool could not complete.",
	});
	expect(warn).toHaveBeenCalledExactlyOnceWith("Chat request failed", {
		errorClass: "Error",
	});
});

it.each([
	{ ...chartSpec, type: "custom" },
	{ ...chartSpec, sql: "   " },
	{ ...chartSpec, rows: [["model-generated"]] },
])("rejects an invalid chart spec before running the query", async (spec) => {
	const { named, runQuery } = chat("schema");
	await expect(named("render_chart").execute({ spec })).rejects.toThrow(
		/^invalid-input: /,
	);
	expect(runQuery).not.toHaveBeenCalled();
});

it("reports a mapped column missing from the chart query result", async () => {
	const { named } = chat("schema");
	await expect(
		named("render_chart").execute({ spec: { ...chartSpec, value: "missing" } }),
	).rejects.toThrow('Chart column "missing" is missing from the query result.');
});

it.each(["schema", "samples", "results"] as const)(
	"streams chart rows only to the client in %s mode",
	async (mode) => {
		const { named, runQuery } = chat(mode);
		const chart = named("render_chart");
		const output = await chart.execute({ spec: chartSpec });
		expect(runQuery).toHaveBeenCalledExactlyOnceWith({
			userId: "u1",
			connectionId: "c1",
			origin: "chat",
			sql,
			maxRows: MAX_CHART_ROWS,
		});
		expect(output).toMatchObject({
			ok: true,
			value: { ...result, spec: chartSpec },
		});
		expect(await chart.toModelOutput(output)).toEqual({
			type: "text",
			value: "Chart rendered from 25 rows.",
		});
	},
);

it("trims chart results to the cap and flags truncation", async () => {
	const { named, runQuery } = chat("schema");
	runQuery.mockResolvedValueOnce({
		...result,
		rows: Array.from({ length: MAX_CHART_ROWS + 1 }, () => ["value"]),
	});
	const chart = named("render_chart");
	const output = await chart.execute({ spec: chartSpec });
	expect(output).toMatchObject({ value: { truncated: true } });
	expect((output as typeof rowsOutput).value.rows).toHaveLength(MAX_CHART_ROWS);
	expect(await chart.toModelOutput(output)).toEqual({
		type: "text",
		value: "Chart rendered from the first 50000 rows.",
	});
});
