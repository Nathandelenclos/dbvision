import {
	APICallError,
	parseJsonEventStream,
	readUIMessageStream,
	simulateReadableStream,
	type UIMessage,
	uiMessageChunkSchema,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { assert, expect, it, onTestFinished, vi } from "vitest";
import { openDatabase } from "../../db/index.ts";
import { execution } from "../../db/schema.ts";
import { createConfiguredLanguageModel } from "../../llm/infrastructure/configured-model.ts";
import {
	DriverError,
	type ResultSet,
} from "../../target-databases/domain/port.ts";
import {
	cookieFrom,
	credentials,
	newDataDir,
	newSecret,
	post,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";
import { stubDriver } from "../../testing/stub-driver.ts";

vi.mock(import("../../llm/infrastructure/configured-model.ts"), () => ({
	createConfiguredLanguageModel: vi.fn(),
}));

const sql = "SELECT label FROM items";
const result: ResultSet = {
	columns: [{ name: "label", type: "text", kind: "text" }],
	rows: [["row-visible-to-owner"]],
	truncated: false,
};

async function fixture() {
	const execute = vi.fn(async () => result);
	const dataDir = newDataDir();
	const app = startApp({
		dataDir,
		allowSignUp: true,
		createDriver: () => ({ ...stubDriver(), execute }),
	});
	const owner = await signUp(app, credentials("owner"));
	assert(owner.ok);
	const cookie = cookieFrom(owner);
	const { user } = (await owner.json()) as { user: { id: string } };
	async function connect(name: string) {
		const saved = await post(
			app,
			"/api/connections",
			{
				name,
				engine: "postgres",
				host: "shop.internal",
				port: 5432,
				database: "shop",
				user: "reader",
				aiDataMode: "schema",
			},
			cookie,
		);
		assert(saved.status === 201);
		return ((await saved.json()) as { id: string }).id;
	}
	const id = await connect("Shop");
	const path = `/api/connections/${id}/chat`;
	async function configure() {
		const saved = await send(
			app,
			"PUT",
			"/api/llm-settings",
			{
				provider: "openai",
				model: "test-model",
				apiKey: newSecret(),
			},
			cookie,
		);
		assert(saved.ok);
	}
	return { app, dataDir, execute, id, path, cookie, user, configure, connect };
}

type ModelStream = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type ModelChunk =
	ModelStream["stream"] extends ReadableStream<infer Chunk> ? Chunk : never;

function step(
	reason: "stop" | "tool-calls",
	...chunks: ModelChunk[]
): ModelStream {
	return {
		stream: simulateReadableStream({
			chunks: [
				...chunks,
				{
					type: "finish",
					finishReason: { unified: reason, raw: undefined },
					usage: {
						inputTokens: {
							total: 0,
							noCache: 0,
							cacheRead: undefined,
							cacheWrite: undefined,
						},
						outputTokens: { total: 0, text: 0, reasoning: undefined },
					},
				},
			],
		}),
	};
}

function queryModel(connectionId: string) {
	const model = new MockLanguageModelV4({
		doStream: [
			step("tool-calls", {
				type: "tool-call",
				toolCallId: "query-1",
				toolName: "run_query",
				input: JSON.stringify({ connectionId, sql }),
			}),
			step(
				"stop",
				{ type: "text-start", id: "answer" },
				{ type: "text-delta", id: "answer", delta: "One row." },
				{ type: "text-end", id: "answer" },
			),
		],
	});
	vi.mocked(createConfiguredLanguageModel).mockReturnValueOnce(model);
	return model;
}

async function streamedParts(response: Response) {
	expect(response.status).toBe(200);
	assert(response.body);
	const stream = parseJsonEventStream({
		stream: response.body,
		schema: uiMessageChunkSchema,
	}).pipeThrough(
		new TransformStream({
			transform(chunk, controller) {
				if (!chunk.success) throw chunk.error;
				controller.enqueue(chunk.value);
			},
		}),
	);
	let parts: UIMessage["parts"] = [];
	for await (const message of readUIMessageStream({
		stream,
		terminateOnError: true,
	})) {
		parts = message.parts;
	}
	return parts;
}

it("streams a query and its rows to the connection owner while the model gets query metadata", async () => {
	const { app, configure, cookie, dataDir, id, path, user } = await fixture();
	await configure();
	const model = queryModel(id);

	const parts = await streamedParts(
		await post(app, path, { message: "List item labels" }, cookie),
	);
	expect(parts).toContainEqual(
		expect.objectContaining({
			type: "tool-run_query",
			state: "output-available",
			input: expect.objectContaining({ sql }),
			output: { ok: true, value: result },
		}),
	);
	expect(parts).toContainEqual(
		expect.objectContaining({ type: "text", text: "One row." }),
	);
	expect(model.doStreamCalls).toHaveLength(2);
	expect(JSON.stringify(model.doStreamCalls[0]?.prompt)).toContain(
		"read-only PostgreSQL",
	);
	const prompt = JSON.stringify(model.doStreamCalls[1]?.prompt);
	expect(prompt).not.toContain("row-visible-to-owner");
	expect(prompt).toContain(
		JSON.stringify(
			JSON.stringify({
				ok: true,
				value: { columns: result.columns, rowCount: 1, truncated: false },
			}),
		),
	);

	const db = openDatabase(dataDir);
	onTestFinished(() => {
		db.$client.close();
	});
	expect(db.select().from(execution).all()).toMatchObject([
		{
			userId: user.id,
			connectionId: id,
			operation: "execute",
			origin: "chat",
			status: "ok",
			statement: null,
		},
	]);
});

it("refuses a connection owned by someone else", async () => {
	const { app, path, execute } = await fixture();
	const other = await signUp(app, credentials("other"));
	assert(other.ok);
	const response = await post(
		app,
		path,
		{ message: "List item labels" },
		cookieFrom(other),
	);

	expect(response.status).toBe(404);
	expect(await response.json()).toEqual({ error: "Connection not found" });
	expect(execute).not.toHaveBeenCalled();
});

it("requires the owner's LLM settings", async () => {
	const { app, path, cookie } = await fixture();
	const response = await post(
		app,
		path,
		{ message: "List item labels" },
		cookie,
	);

	expect(response.status).toBe(409);
	expect(await response.json()).toEqual({ error: "llm-not-configured" });
});

it.each([
	{ message: "x".repeat(8_001) },
	{ message: "   " },
	{ message: "List item labels", messages: [] },
])("rejects a message outside the one-turn request contract", async (body) => {
	const { app, path, cookie } = await fixture();
	expect((await post(app, path, body, cookie)).status).toBe(400);
});

it("caps the body before parsing it", async () => {
	const { app, path, cookie } = await fixture();
	const escaped = "\\u0061".repeat(8_000);
	const response = await app.request(path, {
		method: "POST",
		headers: { cookie, "content-type": "application/json" },
		body: `{"message":"${escaped}","extra":"${" ".repeat(2_000)}"}`,
	});
	expect(response.status).toBe(413);
});

it("streams a safe tool error when the target refuses the query", async () => {
	const { app, configure, cookie, execute, id, path } = await fixture();
	await configure();
	execute.mockRejectedValueOnce(
		new DriverError("permission", "private driver detail"),
	);
	const model = queryModel(id);

	const parts = await streamedParts(
		await post(app, path, { message: "List item labels" }, cookie),
	);
	expect(parts).toContainEqual(
		expect.objectContaining({
			type: "tool-run_query",
			state: "output-error",
			errorText: "permission: The database denied permission.",
		}),
	);
	expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain(
		"permission: The database denied permission.",
	);
	expect(JSON.stringify({ parts, calls: model.doStreamCalls })).not.toContain(
		"private driver detail",
	);
});

it("refuses model tool calls for a different connection of the same owner", async () => {
	const { app, configure, connect, cookie, execute, path } = await fixture();
	await configure();
	queryModel(await connect("Other"));

	const parts = await streamedParts(
		await post(app, path, { message: "List item labels" }, cookie),
	);
	expect(parts).toContainEqual(
		expect.objectContaining({
			type: "tool-run_query",
			state: "output-error",
			errorText: "connection-not-found: Connection not found",
		}),
	);
	expect(execute).not.toHaveBeenCalled();
});

it("stops a model that keeps listing connections after eight steps", async () => {
	const { app, configure, connect, cookie, id, path } = await fixture();
	await configure();
	await connect("Other");
	const model = new MockLanguageModelV4({
		doStream: Array.from({ length: 9 }, (_, i) =>
			step("tool-calls", {
				type: "tool-call",
				toolCallId: `list-${i}`,
				toolName: "list_connections",
				input: "{}",
			}),
		),
	});
	vi.mocked(createConfiguredLanguageModel).mockReturnValueOnce(model);

	const parts = await streamedParts(
		await post(app, path, { message: "Show my connection" }, cookie),
	);
	const calls = parts.filter((part) => part.type === "tool-list_connections");
	expect(calls).toHaveLength(8);
	expect(calls[0]).toMatchObject({
		state: "output-available",
		output: { ok: true, value: [{ id, name: "Shop", engine: "postgres" }] },
	});
	expect(model.doStreamCalls).toHaveLength(8);
});

it("logs only the provider status when streaming fails", async () => {
	const { app, configure, cookie, path } = await fixture();
	await configure();
	using warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	using error = vi.spyOn(console, "error").mockImplementation(() => {});
	const model = new MockLanguageModelV4({
		doStream: async () => {
			throw new APICallError({
				url: "https://provider.example",
				statusCode: 401,
				message: "private provider detail",
				requestBodyValues: { prompt: "private prompt detail" },
			});
		},
	});
	vi.mocked(createConfiguredLanguageModel).mockReturnValueOnce(model);

	const response = await post(
		app,
		path,
		{ message: "private prompt detail" },
		cookie,
	);
	expect(response.status).toBe(200);
	const body = await response.text();
	expect(body).toContain("The chat request could not complete.");
	expect(body).not.toContain("private");
	expect(warn).toHaveBeenCalledExactlyOnceWith("Chat request failed", {
		status: 401,
	});
	expect(error).not.toHaveBeenCalled();
});
