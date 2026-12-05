import { APICallError, generateText } from "ai";
import { afterEach, expect, it, vi } from "vitest";
import { generateSqlWithAiSdk } from "./ai-sdk-generate-sql.ts";

vi.mock(import("ai"), async (importOriginal) => ({
	...(await importOriginal()),
	generateText: vi.fn(),
}));

afterEach(() => {
	vi.restoreAllMocks();
});

it.each([
	[
		"provider refusal",
		new APICallError({
			url: "https://provider.example",
			requestBodyValues: {},
			statusCode: 401,
			message: "private provider message",
		}),
		{ status: 401 },
	],
	[
		"unexpected error",
		new TypeError("private bug message"),
		{ errorClass: "TypeError" },
	],
])("logs only a safe diagnostic for %s", async (_, error, diagnostic) => {
	vi.mocked(generateText).mockRejectedValueOnce(error);
	const log = vi.spyOn(console, "warn").mockImplementation(() => {});

	await expect(
		generateSqlWithAiSdk("openai/test-model", {
			engine: "postgres",
			request: "List items",
			schema: [],
		}),
	).resolves.toEqual({ error: "sql-generation-failed" });
	expect(log).toHaveBeenCalledExactlyOnceWith(
		"SQL generation failed",
		diagnostic,
	);
});
