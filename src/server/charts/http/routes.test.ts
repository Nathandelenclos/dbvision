import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, expect, it, vi } from "vitest";
import { MAX_CHART_ROWS } from "../../../shared/charts/spec.ts";
import type { AiDataMode } from "../../connections/application/index.ts";
import { queryLimits } from "../../query/application/index.ts";
import type {
	Engine,
	ResultSet,
	Schema,
} from "../../target-databases/domain/port.ts";
import {
	cookieFrom,
	credentials,
	newDataDir,
	post,
	readExecutions,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";
import { stubDriver } from "../../testing/stub-driver.ts";

const { chatModel } = vi.hoisted(() => ({ chatModel: vi.fn() }));
vi.mock("@ai-sdk/openai", () => ({
	createOpenAI: () => ({ chat: chatModel }),
}));
beforeEach(() => vi.resetAllMocks());

const sql = "SELECT 'private SQL literal' AS category, 14 AS amount";
const table = { type: "table", schema: "public", name: "sales" };
const query = { type: "query", sql, maxRows: 27, timeoutMs: 1800 };
const category = { name: "category", type: "varchar", kind: "text" } as const;
const amount = { name: "amount", type: "int", kind: "number" } as const;
const date = { name: "sold_at", type: "date", kind: "date" } as const;
const units = { name: "units", type: "decimal", kind: "decimal" } as const;
const columns = [category, amount, date, units];
const bar = {
	type: "bar",
	title: "Sales by category",
	x: "category",
	y: ["amount"],
	aggregation: "sum",
};
const line = {
	type: "line",
	title: "Sales over time",
	x: "sold_at",
	y: ["amount"],
	aggregation: "sum",
};
const kpi = {
	type: "kpi",
	title: "Total sales",
	value: "amount",
	aggregation: "sum",
};
const scatter = {
	type: "scatter",
	title: "Amount and units",
	x: "amount",
	y: "units",
};
const pie = {
	type: "pie",
	title: "Categories",
	category: "category",
	value: "units",
	aggregation: "sum",
};

const privateDefault = "'private column default'";
const catalog = (schema: string, name: string): Schema => ({
	name: schema,
	tables: [
		{
			name,
			kind: "base table",
			estimatedRows: null,
			columns: [
				{
					name: "category",
					type: "varchar",
					nullable: true,
					default: privateDefault,
				},
			],
			primaryKey: [],
			indexes: [],
			foreignKeys: [],
		},
	],
});
const hostile = { schema: 's"`]', name: 't"`]' };

/** The user message the model received, as the JSON object the adapter sent. */
function modelInput(model: MockLanguageModelV4) {
	const prompt = model.doGenerateCalls[0]?.prompt ?? [];
	const part = prompt.flatMap(({ role, content }) =>
		role === "user" && typeof content !== "string" ? content : [],
	)[0];
	return JSON.parse(part?.type === "text" ? part.text : "null");
}

function modelReply(suggestions: unknown) {
	const model = new MockLanguageModelV4({
		doGenerate: {
			content: [{ type: "text", text: JSON.stringify({ suggestions }) }],
			finishReason: { unified: "stop", raw: "stop" },
			usage: {
				inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
				outputTokens: { total: 1, text: 1, reasoning: 0 },
			},
			warnings: [],
		},
	});
	chatModel.mockReturnValue(model);
	return model;
}

async function setup({
	aiDataMode = "schema",
	engine = "postgres",
	configured = true,
	result = {
		columns,
		rows: Array.from({ length: 28 }, (_, index) => [
			`private-row-${index}#`,
			index,
			"2024-01-01",
			"2",
		]),
		truncated: false,
	},
}: {
	aiDataMode?: AiDataMode;
	engine?: Engine;
	configured?: boolean;
	result?: ResultSet;
} = {}) {
	const dataDir = newDataDir();
	const execute = vi.fn(async () => result);
	const app = startApp({
		dataDir,
		allowSignUp: true,
		createDriver: () => ({
			...stubDriver(),
			execute,
			introspect: async () => ({
				schemas: [
					catalog("public", "sales"),
					catalog(hostile.schema, hostile.name),
				],
			}),
		}),
		supportedEngines: () => [engine],
	});
	const cookie = cookieFrom(await signUp(app, credentials("owner")));
	const target =
		engine === "sqlite"
			? { file: "sales.sqlite" }
			: {
					host: "shop.internal",
					port: 5432,
					database: "shop",
					user: "reader",
					ssl: "require",
				};
	const saved = await post(
		app,
		"/api/connections",
		{ name: "Private connection", aiDataMode, engine, ...target },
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
	const path = `/api/connections/${id}/charts/suggest`;
	return {
		app,
		cookie,
		execute,
		dataDir,
		suggest: (source: unknown, session = cookie) =>
			post(app, path, { source }, session),
	};
}

it.each(["schema", "samples", "results"] as const)(
	"replays the query once, audits it and respects %s mode",
	async (aiDataMode) => {
		const { suggest, execute, dataDir } = await setup({ aiDataMode });
		const model = modelReply(
			aiDataMode === "schema"
				? [
						{ ...bar, x: "column_1", y: ["column_2"] },
						{ ...line, x: "column_3", y: ["column_2"] },
						{ ...kpi, value: "column_2" },
					]
				: [bar, line, kpi],
		);

		const response = await suggest(query);

		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body).toMatchObject({
			suggestions: [bar, line, kpi].map((spec) => ({ ...spec, sql })),
			result: { columns, truncated: true },
			refreshed: true,
		});
		expect(body.result.rows).toHaveLength(query.maxRows);
		expect(execute.mock.calls).toEqual([
			[sql, { maxRows: query.maxRows, timeoutMs: query.timeoutMs }],
		]);
		expect(readExecutions(dataDir)).toMatchObject([
			{ origin: "sql-editor", operation: "execute", status: "ok" },
		]);
		expect(model.doGenerateCalls).toHaveLength(1);
		const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt);
		expect(prompt).toContain("category");
		expect(prompt).toContain("varchar");
		expect(prompt).toContain("role");
		expect(prompt).not.toContain("private SQL literal");
		expect(prompt).not.toContain("Private connection");
		expect(prompt).not.toContain("test-key-not-real");
		expect(prompt.match(/private-row-\d+#/g) ?? []).toHaveLength(
			aiDataMode === "schema" ? 0 : 20,
		);
		expect(prompt).not.toContain("rowCount");
		expect(prompt).not.toContain("truncated");
	},
);

it("keeps literal-derived column names out of the schema-only model payload", async () => {
	const literal = "private SQL literal";
	const { suggest } = await setup({
		result: {
			columns: [{ ...category, name: literal }],
			rows: [[literal]],
			truncated: false,
		},
	});
	const count = { ...kpi, value: "column_1", aggregation: "count" };
	const model = modelReply([count]);

	const response = await suggest(query);

	expect(response.status).toBe(200);
	expect((await response.json()).suggestions).toEqual([
		{ ...count, value: literal, sql },
	]);
	const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt);
	expect(prompt).toContain("column_1");
	expect(prompt).not.toContain(literal);
});

it.each([
	["postgres", 'SELECT * FROM "s""`]"."t""`]"'],
	["sqlite", 'SELECT * FROM "s""`]"."t""`]"'],
	["mysql", 'SELECT * FROM `s"``]`.`t"``]`'],
	["mssql", 'SELECT * FROM [s"`]]].[t"`]]]'],
] as const)(
	"uses a single bounded table read with %s identifier quoting",
	async (engine, statement) => {
		const { suggest, execute, dataDir } = await setup({
			engine,
			aiDataMode: "results",
		});
		const model = modelReply([bar, line, kpi]);

		const response = await suggest({ ...table, ...hostile });

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			suggestions: [bar, line, kpi].map((spec) => ({
				...spec,
				sql: statement,
			})),
			result: { columns, truncated: false },
			refreshed: false,
		});
		expect(execute.mock.calls).toEqual([
			[
				statement,
				{ maxRows: MAX_CHART_ROWS, timeoutMs: queryLimits.timeoutMs.default },
			],
		]);
		// The catalog read that lists the table is separate from the single dataset read.
		expect(
			readExecutions(dataDir).filter(
				({ operation }) => operation === "execute",
			),
		).toMatchObject([{ origin: "explorer", status: "ok" }]);
		expect(
			JSON.stringify(model.doGenerateCalls[0]?.prompt).match(
				/private-row-\d+#/g,
			),
		).toHaveLength(20);
	},
);

it("checks session and ownership, and reports a missing key before reading", async () => {
	const { app, suggest, execute, dataDir } = await setup({ configured: false });
	const other = cookieFrom(await signUp(app, credentials("other")));

	expect((await suggest(table, "")).status).toBe(401);
	expect((await suggest(table, other)).status).toBe(404);
	const missing = await suggest(table);
	expect(missing.status).toBe(409);
	expect(await missing.json()).toEqual({ error: "llm-not-configured" });
	expect(execute).not.toHaveBeenCalled();
	expect(readExecutions(dataDir)).toEqual([]);
	expect(chatModel).not.toHaveBeenCalled();
});

it("rejects malformed or oversized source input before reading", async () => {
	const { suggest, execute } = await setup();

	expect((await suggest({ ...query, sql: "  " })).status).toBe(400);
	expect((await suggest({ ...query, timeoutMs: 999.5 })).status).toBe(400);
	expect(
		(
			await suggest({
				...query,
				sql: `SELECT ${"x".repeat(queryLimits.bodyBytes)}`,
			})
		).status,
	).toBe(413);
	expect((await suggest({ ...table, name: "wrong\0name" })).status).toBe(400);
	expect(execute).not.toHaveBeenCalled();
	expect(chatModel).not.toHaveBeenCalled();
});

it("discards invalid or duplicate suggestions and never executes model-supplied SQL", async () => {
	const { suggest, execute } = await setup({ aiDataMode: "results" });
	const modelSql = "SELECT 'model supplied'";
	modelReply([
		modelSql,
		{ ...bar, sql: modelSql },
		{ ...bar, x: "missing" },
		{ ...line, x: "category" },
		{ ...scatter, y: "category" },
		{ ...kpi, value: "category" },
		bar,
		{ ...bar, title: "Same chart, new title" },
		line,
		kpi,
		scatter,
		pie,
		{
			...kpi,
			title: "Categories counted",
			value: "category",
			aggregation: "count",
		},
	]);

	const response = await suggest(query);

	expect(response.status).toBe(200);
	expect((await response.json()).suggestions).toEqual(
		[bar, line, kpi, scatter, pie].map((spec) => ({ ...spec, sql })),
	);
	expect(execute).toHaveBeenCalledExactlyOnceWith(sql, {
		maxRows: query.maxRows,
		timeoutMs: query.timeoutMs,
	});
});

it("keeps fewer than three valid suggestions and explains when none fit", async () => {
	const { suggest } = await setup({ aiDataMode: "results" });
	const count = { ...kpi, value: "category", aggregation: "count" };
	modelReply([count, { ...kpi, value: "category" }]);

	expect(await (await suggest(query)).json()).toMatchObject({
		suggestions: [{ ...count, sql }],
	});

	modelReply([{ ...kpi, value: "category" }]);
	const none = await suggest(query);
	expect(none.status).toBe(200);
	expect(await none.json()).toMatchObject({
		suggestions: [],
		explanation: expect.stringMatching(/columns/i),
	});
});

it("caps table and query datasets, preserves truncation and clamps the replay options", async () => {
	const { suggest, execute } = await setup({
		result: {
			columns: [amount],
			rows: Array.from({ length: MAX_CHART_ROWS + 1 }, () => [14]),
			truncated: false,
		},
	});
	modelReply([kpi]);

	const tableResponse = await suggest(table);
	const tableResult = (await tableResponse.json()).result;
	expect(tableResult.rows).toHaveLength(MAX_CHART_ROWS);
	expect(tableResult.truncated).toBe(true);

	const queryResponse = await suggest({
		...query,
		maxRows: MAX_CHART_ROWS + 1,
		timeoutMs: 1,
	});
	const queryResult = (await queryResponse.json()).result;
	expect(queryResult.rows).toHaveLength(queryLimits.maxRows.max);
	expect(queryResult.truncated).toBe(true);
	expect(execute).toHaveBeenLastCalledWith(sql, {
		maxRows: queryLimits.maxRows.max,
		timeoutMs: queryLimits.timeoutMs.min,
	});
});

it("explains an empty source without calling the model", async () => {
	const { suggest } = await setup({
		result: { columns, rows: [], truncated: false },
	});
	const response = await suggest(query);
	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({
		suggestions: [],
		explanation: expect.stringMatching(/no rows/i),
	});
	expect(chatModel).not.toHaveBeenCalled();
});

it("returns a fixed error when the model responds with the wrong shape", async () => {
	const { suggest } = await setup();
	modelReply("private provider response");
	const response = await suggest(query);
	expect(response.status).toBe(502);
	expect(await response.json()).toEqual({ error: "chart-suggestion-failed" });
});

it.each([
	[
		new APICallError({
			url: "https://provider.example",
			requestBodyValues: {},
			statusCode: 429,
			message: "private provider detail",
		}),
		502,
		"chart-suggestion-failed",
	],
	[new Error("private internal detail"), 500, "Internal Server Error"],
] as const)(
	"separates provider failures from unexpected errors",
	async (failure, status, error) => {
		const { suggest } = await setup();
		chatModel.mockReturnValue(
			new MockLanguageModelV4({
				doGenerate: async () => {
					throw failure;
				},
			}),
		);

		const response = await suggest(query);

		expect(response.status).toBe(status);
		expect(await response.json()).toEqual({ error });
	},
);

it("limits the model's sample to the existing tool byte budget", async () => {
	const largeValue = "z".repeat(64 * 1024);
	const { suggest } = await setup({
		aiDataMode: "samples",
		result: {
			columns: [category],
			rows: [["small"], [largeValue]],
			truncated: true,
		},
	});
	const model = modelReply([]);
	const response = await suggest(query);

	expect(await response.json()).toMatchObject({
		result: { rows: [["small"], [largeValue]], truncated: true },
	});
	const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt);
	expect(prompt).toContain("small");
	expect(prompt).not.toContain(largeValue);
});

it.each([
	['public"; DROP TABLE sales; --', "sales"],
	["public", 'sales" UNION SELECT secret FROM vault --'],
	["public", "sales; SELECT 1"],
	["public", "Sales"],
	["PUBLIC", "sales"],
	["public.sales", "sales"],
	["public", "public.sales"],
	["information_schema", "tables"],
	["public", `${"long".repeat(10_000)}`],
	["público", "sales"],
])(
	"refuses to build SQL for %j.%j, which the catalog does not list",
	async (schema, name) => {
		const { suggest, execute, dataDir } = await setup({
			aiDataMode: "results",
		});
		modelReply([kpi]);

		const response = await suggest({ type: "table", schema, name });

		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: "Table not found" });
		expect(execute).not.toHaveBeenCalled();
		expect(chatModel).not.toHaveBeenCalled();
		expect(
			readExecutions(dataDir).filter(
				({ operation }) => operation === "execute",
			),
		).toEqual([]);
	},
);

const roles = [
	{ name: "category", type: "varchar", role: "categorical" },
	{ name: "amount", type: "int", role: "measure" },
	{ name: "sold_at", type: "date", role: "temporal" },
	{ name: "units", type: "decimal", role: "measure" },
];

it.each([
	["schema", { columns: roles }],
	[
		"samples",
		{
			columns: roles,
			rows: Array.from({ length: 20 }, (_, i) => [
				`private-row-${i}#`,
				i,
				"2024-01-01",
				"2",
			]),
		},
	],
] as const)(
	"sends exactly this payload to the model in %s mode, with no SQL, default or name",
	async (aiDataMode, expected) => {
		const { suggest } = await setup({ aiDataMode });
		const model = modelReply([kpi]);

		for (const source of [table, query]) {
			chatModel.mockReturnValue(model);
			model.doGenerateCalls.length = 0;
			expect((await suggest(source)).status).toBe(200);

			const input = modelInput(model);
			expect(input).toEqual(
				source === query && aiDataMode === "schema"
					? {
							columns: roles.map((column, i) => ({
								...column,
								name: `column_${i + 1}`,
							})),
						}
					: expected,
			);
			const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt);
			for (const secret of [
				"private SQL literal",
				"SELECT",
				"private column default",
				"Private connection",
				"shop.internal",
				"test-key-not-real",
			])
				expect(prompt).not.toContain(secret);
		}
	},
);
