import { convertToModelMessages, type UIMessage } from "ai";
import { expect, it } from "vitest";
import { aiSdkTools } from "./ai-sdk-tools.ts";
import { historyMessage, storedAnswer } from "./chat-history.ts";

const tools = { run_query: {}, sample_rows: {} };
const rows = [["row-value-1"], ["row-value-2"]];

function answer(parts: unknown[]): UIMessage {
	return { id: "a1", role: "assistant", parts: parts as UIMessage["parts"] };
}

it("stores the tool name, the query, the row count and the error code but no row value", () => {
	const stored = storedAnswer(
		answer([
			{ type: "text", text: "Two rows." },
			{
				type: "tool-run_query",
				toolCallId: "1",
				state: "output-available",
				input: { connectionId: "c1", sql: "SELECT 1", maxRows: 5 },
				output: { ok: true, value: { columns: [], rows, truncated: false } },
			},
			{
				type: "tool-sample_rows",
				toolCallId: "2",
				state: "output-available",
				input: { connectionId: "c1", schema: "public", table: "items" },
				output: { ok: true, value: { columns: [], rows, truncated: false } },
			},
			{
				type: "tool-run_query",
				toolCallId: "3",
				state: "output-error",
				input: { sql: "SELECT broken" },
				errorText: "permission: The database denied permission.",
			},
			{
				type: "tool-run_query",
				toolCallId: "4",
				state: "output-error",
				input: { sql: "SELECT 2" },
				errorText: "Value 'row-value-1' is not valid",
			},
		]),
		tools,
	);

	expect(stored).toEqual([
		{ type: "text", text: "Two rows." },
		{ type: "tool", name: "run_query", sql: "SELECT 1", rowCount: 2 },
		{ type: "tool", name: "sample_rows", rowCount: 2 },
		{
			type: "tool",
			name: "run_query",
			sql: "SELECT broken",
			errorCode: "permission",
		},
		{
			type: "tool",
			name: "run_query",
			sql: "SELECT 2",
			errorCode: "tool-failed",
		},
	]);
	expect(JSON.stringify(stored)).not.toContain("row-value");
});

it("drops tool calls that did not finish and tools the catalog does not know", () => {
	expect(
		storedAnswer(
			answer([
				{
					type: "tool-run_query",
					toolCallId: "1",
					state: "input-available",
					input: { sql: "SELECT 1" },
				},
				{
					type: "tool-drop_table",
					toolCallId: "2",
					state: "output-available",
					input: {},
					output: { ok: true },
				},
			]),
			tools,
		),
	).toEqual([]);
});

it("replays a stored tool call with its row count and no row for the model", () => {
	const message = historyMessage(
		{
			id: "a1",
			role: "assistant",
			parts: [
				{ type: "tool", name: "run_query", sql: "SELECT 1", rowCount: 2 },
				{ type: "tool", name: "run_query", errorCode: "permission" },
			],
		},
		"c1",
	);

	expect(message.parts).toMatchObject([
		{
			type: "dynamic-tool",
			toolName: "run_query",
			state: "output-available",
			input: { sql: "SELECT 1", connectionId: "c1" },
			output: { ok: true, value: { rowCount: 2, rowsOmitted: true } },
		},
		{ type: "step-start" },
		{ type: "dynamic-tool", state: "output-error", errorText: "permission" },
		{ type: "step-start" },
	]);
});

it("stores and replays the chart spec and source SQL without rows", async () => {
	const sql = "SELECT amount FROM orders";
	const spec = {
		type: "kpi",
		title: "Orders",
		sql,
		value: "amount",
		aggregation: "sum",
	};
	const sdkTools = aiSdkTools(
		{
			userId: "u1",
			origin: "chat",
			connections: {
				list: async () => [],
				aiDataMode: async () => "schema",
				listTables: async () => [],
				describeTable: async () => null,
				sampleRows: async () => undefined,
				runQuery: async () => undefined,
			},
		},
		"c1",
	);
	const stored = storedAnswer(
		answer([
			{
				type: "tool-render_chart",
				toolCallId: "4",
				state: "output-available",
				input: { spec },
				output: {
					ok: true,
					value: {
						spec,
						columns: [{ name: "amount" }],
						rows,
						truncated: false,
					},
				},
			},
		]),
		sdkTools,
	);

	expect(stored).toEqual([
		{ type: "tool", name: "render_chart", chartSpec: spec, sql, rowCount: 2 },
	]);
	const replay = historyMessage(
		{ id: "a1", role: "assistant", parts: stored },
		"c1",
	);
	expect(replay.parts[0]).toMatchObject({ input: { spec } });
	const messages = await convertToModelMessages([replay], { tools: sdkTools });
	expect(messages[1]?.content).toMatchObject([
		{ output: { type: "text", value: "Chart rendered from 2 rows." } },
	]);
	expect(JSON.stringify(messages)).not.toContain("row-value");
});
