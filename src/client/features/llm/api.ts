import { queryOptions } from "@tanstack/react-query";
import type { InferRequestType, InferResponseType } from "hono/client";
import { api, requireOk } from "../../api.ts";
import { retryTransient } from "../auth/index.ts";

const settings = api.api["llm-settings"];

export type LlmSettingsInput = InferRequestType<typeof settings.$put>["json"];
export type LlmSettings = InferResponseType<typeof settings.$get, 200>;
export const emptyLlmSettings = {
	configured: false,
	provider: null,
	model: null,
	baseUrl: null,
	hasKey: false,
} as const;

export function llmSettingsQuery(userId: string | undefined) {
	return queryOptions({
		queryKey: ["llm-settings", userId],
		enabled: !!userId,
		retry: retryTransient,
		queryFn: async ({ signal }) => {
			const response = await settings.$get({}, { init: { signal } });
			requireOk(response, "Could not load AI settings.");
			return response.json();
		},
	});
}

export async function saveLlmSettings(input: LlmSettingsInput) {
	const response = await settings.$put({ json: input });
	if (response.status === 400 || response.status === 409) {
		const body = await response.json();
		if ("error" in body && typeof body.error === "string") return body.error;
	}
	requireOk(response, "Could not save AI settings.");
}

export async function testLlmSettings() {
	const response = await settings.test.$post();
	if (response.status === 409) {
		return { ok: false, message: "Save AI settings before testing." } as const;
	}
	requireOk(response, "Could not test AI settings.");
	return response.json();
}

export async function removeLlmSettings() {
	const response = await settings.$delete();
	requireOk(response, "Could not remove AI settings.");
}
