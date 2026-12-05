import { llmKeyAssociatedData } from "../../crypto/llm-key-context.ts";
import type { createSecretBox } from "../../crypto/secret-box.ts";
import type { LlmSettings } from "../domain/settings.ts";
import { createLanguageModel } from "./model.ts";

export function createConfiguredLanguageModel(
	{ open }: Pick<ReturnType<typeof createSecretBox>, "open">,
	compatibleFetch: typeof fetch,
	settings: LlmSettings,
) {
	return createLanguageModel(
		settings,
		open(
			settings.apiKey,
			llmKeyAssociatedData(settings.userId, settings.provider),
		),
		compatibleFetch,
	);
}
