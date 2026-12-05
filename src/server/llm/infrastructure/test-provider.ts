import { APICallError, generateText } from "ai";
import { llmKeyAssociatedData } from "../../crypto/llm-key-context.ts";
import type { createSecretBox } from "../../crypto/secret-box.ts";
import type { LlmSettings, ProviderTest } from "../domain/settings.ts";
import { createLanguageModel } from "./model.ts";

export async function testProvider(
	{ open }: Pick<ReturnType<typeof createSecretBox>, "open">,
	compatibleFetch: typeof fetch,
	settings: LlmSettings,
): Promise<ProviderTest> {
	// A key that cannot be opened (lost master key, tampered row) is a server fault, not a
	// provider failure: it propagates to the route's fixed error log instead of being masked.
	const model = createLanguageModel(
		settings,
		open(
			settings.apiKey,
			llmKeyAssociatedData(settings.userId, settings.provider),
		),
		compatibleFetch,
	);
	const abortSignal = AbortSignal.timeout(5_000);
	try {
		await generateText({
			model,
			prompt: "Reply OK.",
			maxOutputTokens: 16,
			maxRetries: 0,
			abortSignal,
			// Warnings can include text controlled by the provider.
			onWarning: () => {},
		});
		return { ok: true };
	} catch (error) {
		if (abortSignal.aborted) return { ok: false, reason: "timeout" };
		if (
			APICallError.isInstance(error) &&
			(error.statusCode === 401 || error.statusCode === 403)
		) {
			return { ok: false, reason: "key-rejected" };
		}
		return { ok: false, reason: "provider-failed" };
	}
}
