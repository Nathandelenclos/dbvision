import type { RequireFeature } from "../../../demo/application/index.ts";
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
	deps: { repository: LlmSettingsRepository; requireFeature: RequireFeature },
	userId: string,
): LlmSettingsView {
	deps.requireFeature("ai");
	const settings = deps.repository.get(userId);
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
	deps: {
		repository: LlmSettingsRepository;
		testProvider: (settings: LlmSettings) => Promise<ProviderTest>;
		/** Refuses the test on a public demo, before it does anything (ADR-0019). */
		requireFeature: RequireFeature;
	},
	userId: string,
): Promise<ProviderTest | LlmNotConfigured> {
	deps.requireFeature("ai");
	const llm = requireLlm(deps.repository, userId);
	return llm.ok ? deps.testProvider(llm.settings) : { error: llm.error };
}
