import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { assert, expect, it, onTestFinished } from "vitest";
import { llmKeyAssociatedData } from "../../crypto/llm-key-context.ts";
import { createSecretBox } from "../../crypto/secret-box.ts";
import { openDatabase } from "../../db/index.ts";
import { llmSettings, user } from "../../db/schema.ts";
import { everyFeature } from "../../demo/application/index.ts";
import { newDataDir } from "../../testing/app.ts";
import { saveLlmSettings } from "../application/commands/settings.ts";
import { requireLlm } from "../application/index.ts";
import { createDrizzleLlmSettings } from "./drizzle-llm-settings.ts";

it("stores only a sealed key and removes the settings when their owner is deleted", async () => {
	const db = openDatabase(newDataDir());
	onTestFinished(() => {
		db.$client.close();
	});
	const userId = "owner";
	db.insert(user)
		.values({ id: userId, name: "Owner", email: "owner@example.test" })
		.run();
	const repository = createDrizzleLlmSettings(db);
	const box = createSecretBox(randomBytes(32));
	const apiKey = "test-key-not-real";
	expect(requireLlm(repository, userId)).toEqual({
		ok: false,
		error: "llm-not-configured",
	});

	await saveLlmSettings(
		{
			repository,
			seal: box.seal,
			validateCompatibleUrl: async () => false,
			requireFeature: everyFeature,
		},
		{ userId, provider: "openai", model: "test-model", baseUrl: null, apiKey },
	);

	const row = db.select().from(llmSettings).get();
	assert(row);
	expect(row.apiKey.startsWith("v1.")).toBe(true);
	expect(row.apiKey.includes(apiKey)).toBe(false);
	expect(box.open(row.apiKey, llmKeyAssociatedData(userId, "openai"))).toBe(
		apiKey,
	);
	expect(() =>
		db.$client.prepare("UPDATE llm_settings SET provider = ?").run("unknown"),
	).toThrow(/CHECK constraint/);

	db.delete(user).where(eq(user.id, userId)).run();

	expect(db.select().from(llmSettings).get()).toBeUndefined();
});
