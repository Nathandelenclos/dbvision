import { expect, it } from "vitest";
import { createLanguageModel } from "./model.ts";

it.each([
	["openai", "openai.chat"],
	["anthropic", "anthropic.messages"],
	["mistral", "mistral.chat"],
	["openai-compatible", "openai-compatible.chat"],
] as const)(
	"builds the %s model using its provider adapter",
	(provider, expected) => {
		const model = createLanguageModel(
			{
				provider,
				model: "test-model",
				baseUrl:
					provider === "openai-compatible" ? "https://example.test/v1" : null,
			},
			"test-key-not-real",
			fetch,
		);
		expect(model).toMatchObject({ provider: expected, modelId: "test-model" });
	},
);
