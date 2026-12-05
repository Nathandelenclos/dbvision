import type { SealedSecret } from "../../crypto/secret-box.ts";

export const llmProviders = [
	"openai",
	"anthropic",
	"mistral",
	"openai-compatible",
] as const;
export type LlmProvider = (typeof llmProviders)[number];

export type LlmTarget = {
	provider: LlmProvider;
	model: string;
	baseUrl: string | null;
};

export type LlmSettings = LlmTarget & {
	userId: string;
	apiKey: SealedSecret;
};

export interface LlmSettingsRepository {
	get(userId: string): LlmSettings | undefined;
	save(settings: LlmSettings): void;
	delete(userId: string): void;
}

export type ProviderTest =
	| { ok: true }
	| { ok: false; reason: "timeout" | "key-rejected" | "provider-failed" };
