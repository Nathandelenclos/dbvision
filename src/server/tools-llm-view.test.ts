import {
	convertToModelMessages,
	isStepCount,
	readUIMessageStream,
	simulateReadableStream,
	streamText,
	tool,
	type UIMessage,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it, vi } from "vitest";
import { type ToolContext, toLlmView } from "./tools/application/index.ts";
import { runQuery } from "./tools/application/run-query.ts";

it("keeps query rows in the UI and out of the model's next step and later turns", async () => {
	const input = {
		connectionId: "db",
		sql: "SELECT label FROM orders",
		maxRows: 100,
	};
	const label = "test-row-visible-only-in-ui";
	const columns = [{ name: "label", type: "text", kind: "text" as const }];
	const result = { columns, rows: [[label]], truncated: false };
	const context: ToolContext = {
		origin: "assistant",
		userId: "owner",
		connections: {
			aiDataMode: async () => "schema",
			list: vi.fn(),
			listTables: vi.fn(),
			describeTable: vi.fn(),
			sampleRows: vi.fn(),
			runQuery: async () => result,
		},
	};
	const tools = {
		run_query: tool({
			inputSchema: runQuery.inputSchema,
			execute: (request) => runQuery.execute(request, context),
			toModelOutput: ({ output }) => ({
				type: "text",
				value: JSON.stringify(toLlmView("run_query", output, "schema")),
			}),
		}),
	};
	const usage = {
		inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
		outputTokens: { total: 1, text: 1, reasoning: 0 },
	};
	const call = [
		{
			type: "tool-call",
			toolCallId: "query",
			toolName: "run_query",
			input: JSON.stringify(input),
		},
		{
			type: "finish",
			finishReason: { unified: "tool-calls", raw: undefined },
			usage,
		},
	] as const;
	const answer = [
		{ type: "text-start", id: "text" },
		{ type: "text-delta", id: "text", delta: "Done" },
		{ type: "text-end", id: "text" },
		{
			type: "finish",
			finishReason: { unified: "stop", raw: undefined },
			usage,
		},
	] as const;
	const model = new MockLanguageModelV4({
		doStream: async ({ prompt }) => ({
			stream: simulateReadableStream({
				chunks: [
					...(prompt.some(({ role }) => role === "tool") ? answer : call),
				],
			}),
		}),
	});
	const first: UIMessage = {
		id: "first",
		role: "user",
		parts: [{ type: "text", text: "Run the query." }],
	};
	const stream = streamText({
		model,
		tools,
		stopWhen: isStepCount(2),
		messages: await convertToModelMessages([first], { tools }),
	});
	let assistant: UIMessage | undefined;
	for await (const message of readUIMessageStream({
		stream: stream.toUIMessageStream(),
		terminateOnError: true,
	}))
		assistant = message;
	expect(assistant?.parts).toContainEqual(
		expect.objectContaining({
			state: "output-available",
			output: { ok: true, value: result },
		}),
	);
	if (!assistant) throw new Error("Missing assistant message");

	const next: UIMessage = {
		id: "next",
		role: "user",
		parts: [{ type: "text", text: "What did it return?" }],
	};
	const second = streamText({
		model,
		tools,
		messages: await convertToModelMessages([first, assistant, next], { tools }),
	});
	expect(await second.text).toBe("Done");
	expect(model.doStreamCalls).toHaveLength(3);
	for (const { prompt } of model.doStreamCalls.slice(1)) {
		expect(JSON.stringify(prompt)).not.toContain(label);
		expect(prompt).toContainEqual({
			role: "tool",
			content: [
				{
					type: "tool-result",
					toolCallId: "query",
					toolName: "run_query",
					output: {
						type: "text",
						value: JSON.stringify({
							ok: true,
							value: { columns, rowCount: 1, truncated: false },
						}),
					},
				},
			],
		});
	}
});
