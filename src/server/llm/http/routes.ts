import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SessionVariables } from "../../auth/auth.ts";
import {
	deleteLlmSettings,
	type LlmSettingsCommands,
	saveLlmSettings,
} from "../application/commands/settings.ts";
import {
	getLlmSettings,
	testLlmSettings,
} from "../application/queries/settings.ts";
import {
	type LlmSettings,
	llmProviders,
	type ProviderTest,
} from "../domain/settings.ts";

const settings = z.object({
	provider: z.enum(llmProviders),
	model: z.string().trim().min(1).max(256),
	baseUrl: z.string().trim().max(2048).nullish(),
	apiKey: z
		.string()
		.min(1)
		.max(4096)
		.refine((value) => value.trim() !== "" && !/[\r\n]/.test(value))
		.optional(),
});

const providerMessages = {
	timeout: "The provider did not respond in time.",
	"key-rejected": "The provider rejected the API key.",
	"provider-failed":
		"The provider request failed. Check the settings and try again.",
} as const;

export function llmSettingsRoutes(
	deps: LlmSettingsCommands & {
		testProvider: (settings: LlmSettings) => Promise<ProviderTest>;
	},
) {
	return new Hono<{ Variables: SessionVariables }>()
		.onError((error, c) => {
			if (error instanceof HTTPException && error.status === 400)
				return c.json({ error: "invalid-llm-settings" }, 400);
			// Driver and provider errors can include credentials.
			console.error("LLM settings request failed");
			return c.json({ error: "Internal Server Error" }, 500);
		})
		.get("/", (c) => c.json(getLlmSettings(deps.repository, c.get("user").id)))
		.put(
			"/",
			validator("json", (input, c) => {
				const parsed = settings.safeParse(input);
				if (parsed.success) return parsed.data;
				return c.json({ error: "invalid-llm-settings" }, 400);
			}),
			async (c) => {
				const { baseUrl = null, ...input } = c.req.valid("json");
				const result = await saveLlmSettings(deps, {
					...input,
					baseUrl,
					userId: c.get("user").id,
				});
				if (result.ok) return c.json({ ok: true });
				return c.json(
					{ error: result.error },
					result.error === "provider-changed" ? 409 : 400,
				);
			},
		)
		.delete("/", (c) => {
			deleteLlmSettings(deps.repository, c.get("user").id);
			return c.body(null, 204);
		})
		.post("/test", async (c) => {
			const result = await testLlmSettings(
				deps.repository,
				deps.testProvider,
				c.get("user").id,
			);
			if ("error" in result) return c.json(result, 409);
			return c.json(
				result.ok
					? result
					: { ok: false, message: providerMessages[result.reason] },
			);
		});
}
