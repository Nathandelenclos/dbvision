import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, expect, it, vi } from "vitest";
import type { Table } from "../../target-databases/domain/port.ts";
import {
	cookieFrom,
	credentials,
	post,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";
import { stubDriver } from "../../testing/stub-driver.ts";

const { chatModel } = vi.hoisted(() => ({ chatModel: vi.fn() }));
vi.mock("@ai-sdk/openai", () => ({
	createOpenAI: () => ({ chat: chatModel }),
}));

beforeEach(() => vi.clearAllMocks());

const rowValue = "private row value";
const invoice = {
	name: "invoices",
	kind: "base table",
	estimatedRows: 100,
	columns: [
		{ name: "id", type: "integer", nullable: false, default: rowValue },
	],
	primaryKey: ["id"],
	foreignKeys: [],
	indexes: [],
} satisfies Table;
const proposal = {
	sql: "SELECT id FROM public.invoices",
	explanation: "Lists invoice IDs.",
};

function modelReply(text: string) {
	return new MockLanguageModelV4({
		doGenerate: {
			content: [{ type: "text", text }],
			finishReason: { unified: "stop", raw: "stop" },
			usage: {
				inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
				outputTokens: { total: 1, text: 1, reasoning: 0 },
			},
			warnings: [],
		},
	});
}

async function setup(configured = true) {
	const readRows = async () => ({
		columns: [],
		rows: [[rowValue]],
		truncated: false,
	});
	const driver = {
		...stubDriver(),
		introspect: vi.fn(async () => ({
			schemas: [{ name: "public", tables: [invoice] }],
		})),
		readPage: vi.fn(readRows),
		execute: vi.fn(readRows),
	};
	const app = startApp({
		allowSignUp: true,
		createDriver: () => driver,
		supportedEngines: () => ["postgres"],
	});
	const cookie = cookieFrom(await signUp(app, credentials("owner")));
	const saved = await post(
		app,
		"/api/connections",
		{
			name: "Shop",
			engine: "postgres",
			host: "shop.internal",
			port: 5432,
			database: "shop",
			user: "reader",
			ssl: "require",
		},
		cookie,
	);
	expect(saved.status).toBe(201);
	const { id } = (await saved.json()) as { id: string };
	if (configured) {
		const settings = await send(
			app,
			"PUT",
			"/api/llm-settings",
			{
				provider: "openai",
				model: "test-model",
				apiKey: "test-key-not-real",
			},
			cookie,
		);
		expect(settings.status).toBe(200);
	}
	const path = `/api/connections/${id}`;
	return {
		app,
		cookie,
		driver,
		path,
		generate: (request: string, session = cookie) =>
			post(app, `${path}/sql/generate`, { request }, session),
	};
}

it("returns a proposal from the cached catalog without reading or executing SQL", async () => {
	const { app, cookie, driver, path, generate } = await setup();
	const model = modelReply(JSON.stringify(proposal));
	chatModel.mockReturnValue(model);

	expect(
		(await send(app, "GET", `${path}/structure`, undefined, cookie)).status,
	).toBe(200);
	const response = await generate("List invoices");

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual(proposal);
	expect(model.doGenerateCalls).toHaveLength(1);
	const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt);
	for (const text of [
		"PostgreSQL",
		"invoices",
		"integer",
		"primaryKey",
		"List invoices",
	]) {
		expect(prompt).toContain(text);
	}
	expect(prompt).not.toContain(rowValue);
	expect(driver.introspect).toHaveBeenCalledOnce();
	expect(driver.readPage).not.toHaveBeenCalled();
	expect(driver.execute).not.toHaveBeenCalled();
});

it("checks session and ownership before reporting missing settings or reading the catalog", async () => {
	const { app, driver, generate } = await setup(false);
	const other = cookieFrom(await signUp(app, credentials("other")));

	expect((await generate("List invoices", "")).status).toBe(401);
	expect((await generate("List invoices", other)).status).toBe(404);
	const missing = await generate("List invoices");
	expect(missing.status).toBe(409);
	expect(await missing.json()).toEqual({ error: "llm-not-configured" });
	expect(driver.introspect).not.toHaveBeenCalled();
	expect(chatModel).not.toHaveBeenCalled();
});

it("rejects a request over the length cap before reaching the database or model", async () => {
	const { driver, generate } = await setup();

	expect((await generate("a".repeat(2001))).status).toBe(400);
	expect((await generate("a".repeat(16_384))).status).toBe(413);
	expect(driver.introspect).not.toHaveBeenCalled();
	expect(chatModel).not.toHaveBeenCalled();
});

it.each([
	[
		"invalid output",
		modelReply(
			JSON.stringify({ sql: "SELECT 1", explanation: rowValue.repeat(50) }),
		),
		"invalid-generated-sql",
	],
	[
		"provider failure",
		new MockLanguageModelV4({
			doGenerate: async () => {
				throw new Error(rowValue);
			},
		}),
		"sql-generation-failed",
	],
])("returns a fixed error for %s", async (_, model, error) => {
	const { generate } = await setup();
	chatModel.mockReturnValue(model);

	const response = await generate("List invoices");
	expect(response.status).toBe(502);
	const body = await response.text();
	expect(JSON.parse(body)).toMatchObject({ error });
	expect(body).not.toContain(rowValue);
});
