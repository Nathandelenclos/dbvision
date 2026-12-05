import {
	APICallError,
	parseJsonEventStream,
	readUIMessageStream,
	simulateReadableStream,
	type UIMessage,
	uiMessageChunkSchema,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { assert, beforeEach, expect, it, vi } from "vitest";
import { createSecretBox } from "../../crypto/secret-box.ts";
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
	readExecutions,
	send,
	signUp,
	startApp,
	withTestDatabase,
} from "../../testing/app.ts";
import { stubDriver } from "../../testing/stub-driver.ts";

const { chatModel } = vi.hoisted(() => ({ chatModel: vi.fn() }));
vi.mock("@ai-sdk/openai", () => ({
	createOpenAI: () => ({ chat: chatModel }),
}));
beforeEach(() => {
	chatModel.mockReset();
});

const sql = "SELECT label FROM items";
const result: ResultSet = {
	columns: [{ name: "label", type: "text", kind: "text" }],
	rows: [["row-visible-to-owner"]],
	truncated: false,
};

async function fixture() {
	const execute = vi.fn(async () => result);
	const dataDir = newDataDir();
	const secret = newSecret();
	const options = {
		dataDir,
		secret,
		secretBox: createSecretBox(Buffer.from(newSecret(), "base64url")),
		allowSignUp: true,
		createDriver: () => ({ ...stubDriver(), execute }),
	};
	const app = startApp(options);
	const owner = await signUp(app, credentials("owner"));
	assert(owner.ok);
	const cookie = cookieFrom(owner);
	const { user } = (await owner.json()) as { user: { id: string } };
	async function connect(name: string, sessionCookie = cookie) {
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
			sessionCookie,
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
	return {
		app,
		dataDir,
		execute,
		id,
		path,
		cookie,
		user,
		configure,
		connect,
		reload: () => startApp(options),
	};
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
	chatModel.mockReturnValueOnce(model);
	return model;
}

function textModel(text: string) {
	const model = new MockLanguageModelV4({
		doStream: [
			step(
				"stop",
				{ type: "text-start", id: "answer" },
				{ type: "text-delta", id: "answer", delta: text },
				{ type: "text-end", id: "answer" },
			),
		],
	});
	chatModel.mockReturnValueOnce(model);
	return model;
}

async function saveConversation(response: Response) {
	expect(response.status).toBe(200);
	const conversationId = response.headers.get("X-Conversation-Id");
	assert(conversationId);
	await streamedParts(response);
	return conversationId;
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

	expect(readExecutions(dataDir)).toMatchObject([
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

it("streams chart rows to the owner, audits the read, and saves only the chart metadata", async () => {
	const { app, configure, cookie, dataDir, execute, id, path, user } =
		await fixture();
	await configure();
	const spec = {
		type: "kpi",
		title: "Items",
		sql,
		value: "label",
		aggregation: "count",
	};
	const model = new MockLanguageModelV4({
		doStream: [
			step("tool-calls", {
				type: "tool-call",
				toolCallId: "chart-1",
				toolName: "render_chart",
				input: JSON.stringify({ spec }),
			}),
			step("stop"),
		],
	});
	chatModel.mockReturnValueOnce(model);
	const response = await post(
		app,
		path,
		{ message: "Chart item count" },
		cookie,
	);
	const conversationId = response.headers.get("X-Conversation-Id");
	const parts = await streamedParts(response);

	expect(parts).toContainEqual(
		expect.objectContaining({
			type: "tool-render_chart",
			state: "output-available",
			output: { ok: true, value: { ...result, spec } },
		}),
	);
	expect(execute).toHaveBeenCalledExactlyOnceWith(
		sql,
		expect.objectContaining({ maxRows: 50_000 }),
	);
	expect(readExecutions(dataDir)).toMatchObject([
		{
			userId: user.id,
			connectionId: id,
			operation: "execute",
			origin: "chat",
			status: "ok",
		},
	]);
	const prompt = JSON.stringify(model.doStreamCalls[1]?.prompt);
	expect(prompt).toContain("Chart rendered from 1 row.");
	expect(prompt).not.toContain("row-visible-to-owner");
	const saved = await send(
		app,
		"GET",
		`${path}/conversations/${conversationId}`,
		undefined,
		cookie,
	);
	const conversation = await saved.json();
	expect(conversation.messages[1].parts).toEqual([
		{ type: "tool", name: "render_chart", sql, chartSpec: spec, rowCount: 1 },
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

it("replays sanitized history after a reload and saves each turn once in order", async () => {
	const { app, configure, cookie, id, path, reload } = await fixture();
	await configure();
	queryModel(id);
	const firstMessage = "List item labels";
	const conversationId = await saveConversation(
		await post(app, path, { message: firstMessage }, cookie),
	);

	const reloaded = reload();
	const model = textModel("Still one row.");
	const followUp = "How many were there?";
	expect(
		await saveConversation(
			await post(reloaded, path, { conversationId, message: followUp }, cookie),
		),
	).toBe(conversationId);

	const [call] = model.doStreamCalls;
	expect(call?.prompt.map(({ role }) => role)).toEqual([
		"system",
		"user",
		"assistant",
		"tool",
		"assistant",
		"user",
	]);
	const prompt = JSON.stringify(call?.prompt);
	for (const text of [firstMessage, sql, "rowCount", "One row.", followUp]) {
		expect(prompt).toContain(text);
	}
	expect(prompt).not.toContain("row-visible-to-owner");
	expect(prompt).not.toContain('"columns"');

	const saved = await send(
		reloaded,
		"GET",
		`${path}/conversations/${conversationId}`,
		undefined,
		cookie,
	);
	expect(saved.status).toBe(200);
	const conversation = await saved.json();
	expect(conversation).toMatchObject({
		id: conversationId,
		title: firstMessage,
		messages: [
			{ role: "user", parts: [{ type: "text", text: firstMessage }] },
			{
				role: "assistant",
				parts: [
					{ type: "tool", name: "run_query", sql, rowCount: 1 },
					{ type: "text", text: "One row." },
				],
			},
			{ role: "user", parts: [{ type: "text", text: followUp }] },
			{ role: "assistant", parts: [{ type: "text", text: "Still one row." }] },
		],
	});
	expect(conversation.messages[1].parts[0]).toEqual({
		type: "tool",
		name: "run_query",
		sql,
		rowCount: 1,
	});
});

it("keeps conversation titles, message text, and query SQL encrypted in SQLite", async () => {
	const { app, configure, cookie, dataDir, id, path } = await fixture();
	await configure();
	queryModel(id);
	const question = "List item labels";
	const conversationId = await saveConversation(
		await post(app, path, { message: question }, cookie),
	);

	withTestDatabase(dataDir, ({ $client: db }) => {
		const conversation = db
			.prepare<[string], { title: string }>(
				"SELECT title FROM chat_conversation WHERE id = ?",
			)
			.get(conversationId);
		const messages = db
			.prepare<[string], { parts: string }>(
				"SELECT parts FROM chat_message WHERE conversation_id = ?",
			)
			.all(conversationId);
		expect(conversation?.title).toMatch(/^v1\./);
		expect(conversation?.title).not.toContain(question);
		expect(messages).toHaveLength(2);
		for (const { parts } of messages) {
			expect(parts).toMatch(/^v1\./);
			expect(parts).not.toContain(question);
			expect(parts).not.toContain("One row.");
			expect(parts).not.toContain(sql);
		}
	});
});

async function copiedHistoryFixture() {
	const { app, configure, cookie, dataDir, path } = await fixture();
	await configure();
	textModel("First answer");
	const conversationId = await saveConversation(
		await post(app, path, { message: "First question" }, cookie),
	);
	textModel("Second answer");
	const otherId = await saveConversation(
		await post(app, path, { message: "Second question" }, cookie),
	);

	withTestDatabase(dataDir, ({ $client: db }) => {
		db.prepare(
			"UPDATE chat_conversation SET title = (SELECT title FROM chat_conversation WHERE id = ?) WHERE id = ?",
		).run(otherId, conversationId);
		db.prepare(
			"UPDATE chat_message SET parts = (SELECT parts FROM chat_message WHERE conversation_id = ? AND role = 'assistant') WHERE conversation_id = ? AND role = 'assistant'",
		).run(otherId, conversationId);
	});
	return { app, cookie, path, conversationId, otherId };
}

it("keeps a conversation with an unreadable title in the owner's list", async () => {
	const { app, cookie, path, conversationId, otherId } =
		await copiedHistoryFixture();
	const list = await send(
		app,
		"GET",
		`${path}/conversations`,
		undefined,
		cookie,
	);
	expect(list.status).toBe(200);
	const conversations = await list.json();
	expect(conversations).toHaveLength(2);
	expect(conversations).toContainEqual(
		expect.objectContaining({ id: otherId, title: "Second question" }),
	);
	expect(conversations).toContainEqual(
		expect.objectContaining({
			id: conversationId,
			title: "Unreadable conversation",
		}),
	);
});

it("hides unreadable message content while preserving readable messages", async () => {
	const { app, cookie, path, conversationId } = await copiedHistoryFixture();
	const detailPath = `${path}/conversations/${conversationId}`;
	const detail = await send(app, "GET", detailPath, undefined, cookie);
	expect(detail.status).toBe(200);
	expect(await detail.json()).toMatchObject({
		title: "Unreadable conversation",
		messages: [
			{ role: "user", parts: [{ type: "text", text: "First question" }] },
			{ role: "assistant", parts: [], unreadable: true },
		],
	});
});

it("replays only readable messages when the owner resumes a conversation", async () => {
	const { app, cookie, path, conversationId } = await copiedHistoryFixture();
	const model = textModel("Follow-up answer");
	await saveConversation(
		await post(
			app,
			path,
			{ conversationId, message: "Follow-up question" },
			cookie,
		),
	);
	const [call] = model.doStreamCalls;
	expect(call?.prompt.map(({ role }) => role)).toEqual([
		"system",
		"user",
		"user",
	]);
	const prompt = JSON.stringify(call?.prompt);
	expect(prompt).toContain("First question");
	expect(prompt).toContain("Follow-up question");
	expect(prompt).not.toContain("Second answer");
});

it("lets the owner delete a conversation with unreadable content", async () => {
	const { app, cookie, path, conversationId } = await copiedHistoryFixture();
	const detailPath = `${path}/conversations/${conversationId}`;
	expect(
		(await send(app, "DELETE", detailPath, undefined, cookie)).status,
	).toBe(204);
	expect((await send(app, "GET", detailPath, undefined, cookie)).status).toBe(
		404,
	);
});

it.each(["another connection", "another user"])(
	"hides a conversation from %s in the chat, read, and delete routes",
	async (scope) => {
		const { app, configure, connect, cookie, path } = await fixture();
		await configure();
		textModel("Mine.");
		const conversationId = await saveConversation(
			await post(app, path, { message: "My question" }, cookie),
		);
		let otherCookie = cookie;
		if (scope === "another user") {
			const other = await signUp(app, credentials("other"));
			assert(other.ok);
			otherCookie = cookieFrom(other);
			expect(
				(
					await send(
						app,
						"GET",
						`${path}/conversations`,
						undefined,
						otherCookie,
					)
				).status,
			).toBe(404);
		}
		const otherPath = `/api/connections/${await connect("Other", otherCookie)}/chat`;
		const itemPath = `${otherPath}/conversations/${conversationId}`;
		expect(
			await (
				await send(
					app,
					"GET",
					`${otherPath}/conversations`,
					undefined,
					otherCookie,
				)
			).json(),
		).toEqual([]);
		const calls = chatModel.mock.calls.length;
		const attempted = await post(
			app,
			otherPath,
			{ conversationId, message: "Hello" },
			otherCookie,
		);
		expect(attempted.status).toBe(404);
		expect(await attempted.json()).toEqual({ error: "Conversation not found" });
		expect(chatModel.mock.calls).toHaveLength(calls);
		expect(
			(await send(app, "GET", itemPath, undefined, otherCookie)).status,
		).toBe(404);
		expect(
			(await send(app, "DELETE", itemPath, undefined, otherCookie)).status,
		).toBe(404);
		expect(
			(
				await send(
					app,
					"GET",
					`${path}/conversations/${conversationId}`,
					undefined,
					cookie,
				)
			).status,
		).toBe(200);
	},
);

it("lists conversations by latest activity and lets the owner delete one", async () => {
	const { app, configure, cookie, path } = await fixture();
	await configure();
	const list = `${path}/conversations`;
	expect((await send(app, "GET", list)).status).toBe(401);
	const listMine = async () =>
		(await send(app, "GET", list, undefined, cookie)).json();
	expect(await listMine()).toEqual([]);

	textModel("First answer");
	const first = await saveConversation(
		await post(app, path, { message: "a".repeat(100) }, cookie),
	);
	textModel("Second answer");
	const second = await saveConversation(
		await post(app, path, { message: "Another conversation" }, cookie),
	);
	expect(await listMine()).toMatchObject([
		{ id: second, title: "Another conversation" },
		{ id: first, title: "a".repeat(80) },
	]);
	textModel("First conversation, new answer");
	await saveConversation(
		await post(
			app,
			path,
			{ conversationId: first, message: "Follow up" },
			cookie,
		),
	);
	expect(await listMine()).toMatchObject([{ id: first }, { id: second }]);

	const item = `${list}/${first}`;
	expect((await send(app, "DELETE", item, undefined, cookie)).status).toBe(204);
	expect((await send(app, "GET", item, undefined, cookie)).status).toBe(404);
	expect(await listMine()).toMatchObject([{ id: second }]);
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
	{ message: "List item labels", conversationId: "not-a-uuid" },
])("rejects a body outside the chat request contract", async (body) => {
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
	const list = await send(
		app,
		"GET",
		`${path}/conversations`,
		undefined,
		cookie,
	);
	const [{ id: conversationId }] = await list.json();
	const saved = await send(
		app,
		"GET",
		`${path}/conversations/${conversationId}`,
		undefined,
		cookie,
	);
	const conversation = await saved.json();
	expect(conversation.messages[1].parts[0]).toEqual({
		type: "tool",
		name: "run_query",
		sql,
		errorCode: "permission",
	});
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
	chatModel.mockReturnValueOnce(model);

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
	chatModel.mockReturnValueOnce(model);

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

it("keeps the question of a failed turn and answers the follow-up", async () => {
	const { app, configure, cookie, path } = await fixture();
	await configure();
	using warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	chatModel.mockReturnValueOnce(
		new MockLanguageModelV4({
			doStream: async () => {
				throw new APICallError({
					url: "https://provider.example",
					statusCode: 401,
					message: "provider down",
					requestBodyValues: {},
				});
			},
		}),
	);
	const failed = await post(app, path, { message: "First try" }, cookie);
	const conversationId = failed.headers.get("X-Conversation-Id");
	assert(conversationId);
	expect(await failed.text()).toContain("The chat request could not complete.");
	expect(warn).toHaveBeenCalledOnce();
	const read = async () =>
		(
			await send(
				app,
				"GET",
				`${path}/conversations/${conversationId}`,
				undefined,
				cookie,
			)
		).json();
	expect(await read()).toMatchObject({
		messages: [{ role: "user", parts: [{ type: "text", text: "First try" }] }],
	});

	const model = textModel("Second answer");
	const followUp = await post(
		app,
		path,
		{ conversationId, message: "Second try" },
		cookie,
	);
	expect(await saveConversation(followUp)).toBe(conversationId);
	expect(JSON.stringify(model.doStreamCalls[0]?.prompt)).toContain("First try");
	expect(
		(await read()).messages.map(({ role }: { role: string }) => role),
	).toEqual(["user", "user", "assistant"]);
});
