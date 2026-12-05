import type {
	LlmSettings,
	LlmSettingsRepository,
	LlmTarget,
	ProviderTest,
} from "../../domain/settings.ts";

type LlmSettingsView =
	| (LlmTarget & { configured: true; hasKey: true })
	| {
			configured: false;
			provider: null;
			model: null;
			baseUrl: null;
			hasKey: false;
	  };

export function getLlmSettings(
	repository: LlmSettingsRepository,
	userId: string,
): LlmSettingsView {
	const settings = repository.get(userId);
	if (!settings) {
		return {
			configured: false,
			provider: null,
			model: null,
			baseUrl: null,
			hasKey: false,
		};
	}
	const { provider, model, baseUrl } = settings;
	return { configured: true, provider, model, baseUrl, hasKey: true };
}

export type LlmNotConfigured = { error: "llm-not-configured" };

export function requireLlm(
	repository: LlmSettingsRepository,
	userId: string,
): { ok: true; settings: LlmSettings } | ({ ok: false } & LlmNotConfigured) {
	const settings = repository.get(userId);
	return settings
		? { ok: true, settings }
		: { ok: false, error: "llm-not-configured" };
}

export async function testLlmSettings(
	repository: LlmSettingsRepository,
	testProvider: (settings: LlmSettings) => Promise<ProviderTest>,
	userId: string,
): Promise<ProviderTest | LlmNotConfigured> {
	const llm = requireLlm(repository, userId);
	return llm.ok ? testProvider(llm.settings) : { error: llm.error };
}
