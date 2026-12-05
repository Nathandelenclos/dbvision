/** Binds the key to its credential slot, its owner, and its provider. */
export function llmKeyAssociatedData(userId: string, provider: string): Buffer {
	return Buffer.from(
		JSON.stringify(["llm_settings.api_key", userId, provider]),
	);
}
