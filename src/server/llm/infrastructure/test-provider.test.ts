import { randomBytes } from "node:crypto";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, expect, it, vi } from "vitest";
import { llmKeyAssociatedData } from "../../crypto/llm-key-context.ts";
import { createSecretBox } from "../../crypto/secret-box.ts";
import type { LlmSettings } from "../domain/settings.ts";
import { createLanguageModel } from "./model.ts";
import { testProvider } from "./test-provider.ts";

vi.mock("./model.ts", () => ({ createLanguageModel: vi.fn() }));

const box = createSecretBox(randomBytes(32));
const key = "test-key-not-real";
const settings: LlmSettings = {
	userId: "owner",
	provider: "openai",
	model: "test-model",
	baseUrl: null,
	apiKey: box.seal(key, llmKeyAssociatedData("owner", "openai")),
};

afterEach(() => {
	vi.clearAllMocks();
	vi.restoreAllMocks();
});

it("tests the key with a single bounded generation and suppresses raw warnings", async () => {
	const warning = vi.spyOn(process, "emitWarning");
	const model = new MockLanguageModelV4({
		doGenerate: {
			content: [{ type: "text", text: "OK" }],
			finishReason: { unified: "stop", raw: "stop" },
			usage: {
				inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
				outputTokens: { total: 1, text: 1, reasoning: 0 },
			},
			warnings: [{ type: "other", message: key }],
		},
	});
	vi.mocked(createLanguageModel).mockReturnValue(model);

	expect(await testProvider(box, fetch, settings)).toEqual({ ok: true });

	expect(createLanguageModel).toHaveBeenCalledWith(settings, key, fetch);
	expect(model.doGenerateCalls).toHaveLength(1);
	expect(model.doGenerateCalls[0]).toMatchObject({ maxOutputTokens: 16 });
	expect(warning).not.toHaveBeenCalled();
});

it("does not retry or expose a provider failure", async () => {
	const model = new MockLanguageModelV4({
		doGenerate: async () => {
			throw new Error(`Rejected ${key}`);
		},
	});
	vi.mocked(createLanguageModel).mockReturnValue(model);

	expect(await testProvider(box, fetch, settings)).toEqual({
		ok: false,
		reason: "provider-failed",
	});
	expect(model.doGenerateCalls).toHaveLength(1);
});

it("reports an expired provider request as a timeout", async () => {
	vi.spyOn(AbortSignal, "timeout").mockReturnValue(
		AbortSignal.abort(new DOMException("Test timeout", "TimeoutError")),
	);
	vi.mocked(createLanguageModel).mockReturnValue(
		new MockLanguageModelV4({
			doGenerate: async ({ abortSignal }) => {
				abortSignal?.throwIfAborted();
				throw new Error("Missing deadline");
			},
		}),
	);

	expect(await testProvider(box, fetch, settings)).toEqual({
		ok: false,
		reason: "timeout",
	});
});

it("does not report a key that cannot be opened as a provider failure", async () => {
	const tampered = { ...settings, userId: "another-user" };

	await expect(testProvider(box, fetch, tampered)).rejects.toThrow();
	expect(createLanguageModel).not.toHaveBeenCalled();
});
