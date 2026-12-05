import { llmKeyAssociatedData } from "../../../crypto/llm-key-context.ts";
import type { createSecretBox } from "../../../crypto/secret-box.ts";
import type {
	LlmSettingsRepository,
	LlmTarget,
} from "../../domain/settings.ts";

type SaveLlmSettings = LlmTarget & { userId: string; apiKey?: string };

export interface LlmSettingsCommands {
	repository: LlmSettingsRepository;
	seal: ReturnType<typeof createSecretBox>["seal"];
	validateCompatibleUrl: (baseUrl: string) => Promise<boolean>;
}

type SaveResult =
	| { ok: true }
	| {
			ok: false;
			error: "invalid-base-url" | "key-required" | "provider-changed";
	  };

export async function saveLlmSettings(
	{ repository, seal, validateCompatibleUrl }: LlmSettingsCommands,
	{ userId, provider, model, baseUrl, apiKey }: SaveLlmSettings,
): Promise<SaveResult> {
	const endpoint = provider === "openai-compatible" ? baseUrl : null;
	if (
		provider === "openai-compatible" &&
		(!endpoint || !(await validateCompatibleUrl(endpoint)))
	) {
		return { ok: false, error: "invalid-base-url" };
	}

	const previous = apiKey === undefined ? repository.get(userId) : undefined;
	if (previous && previous.provider !== provider) {
		return { ok: false, error: "provider-changed" };
	}
	// The saved key must not be sent to a new endpoint without the user supplying it again.
	if (previous && previous.baseUrl !== endpoint) {
		return { ok: false, error: "key-required" };
	}
	const sealed =
		apiKey === undefined
			? previous?.apiKey
			: seal(apiKey, llmKeyAssociatedData(userId, provider));
	if (sealed === undefined) return { ok: false, error: "key-required" };

	repository.save({
		userId,
		provider,
		model,
		baseUrl: endpoint,
		apiKey: sealed,
	});
	return { ok: true };
}

export function deleteLlmSettings(
	repository: LlmSettingsRepository,
	userId: string,
): void {
	repository.delete(userId);
}
