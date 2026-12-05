import { createAnthropic } from "@ai-sdk/anthropic";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LlmTarget } from "../domain/settings.ts";

export function createLanguageModel(
	{ provider, model, baseUrl }: LlmTarget,
	apiKey: string,
	compatibleFetch: typeof fetch,
) {
	switch (provider) {
		case "openai":
			return createOpenAI({ apiKey }).chat(model);
		case "anthropic":
			return createAnthropic({ apiKey })(model);
		case "mistral":
			return createMistral({ apiKey })(model);
		case "openai-compatible":
			if (!baseUrl) throw new Error("Missing OpenAI-compatible base URL.");
			return createOpenAICompatible({
				name: provider,
				apiKey,
				baseURL: baseUrl,
				fetch: compatibleFetch,
			})(model);
	}
}
