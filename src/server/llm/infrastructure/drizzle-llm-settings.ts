import { eq } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import { llmSettings } from "../../db/schema.ts";
import type { LlmSettingsRepository } from "../domain/settings.ts";

export function createDrizzleLlmSettings(
	db: MetadataDatabase,
): LlmSettingsRepository {
	return {
		get(userId) {
			return db
				.select()
				.from(llmSettings)
				.where(eq(llmSettings.userId, userId))
				.get();
		},
		save({ userId, ...settings }) {
			const changes = { ...settings, updatedAt: new Date() };
			db.insert(llmSettings)
				.values({ userId, ...changes })
				.onConflictDoUpdate({ target: llmSettings.userId, set: changes })
				.run();
		},
		delete(userId) {
			db.delete(llmSettings).where(eq(llmSettings.userId, userId)).run();
		},
	};
}
