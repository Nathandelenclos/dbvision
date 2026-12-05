import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { DBAdapter } from "better-auth";
import { APIError } from "better-auth/api";
import { z } from "zod";
import type { ApprovedConsent } from "../mcp/application/grant-repository.ts";
import type { Auth } from "./auth.ts";

const consentSchema = z.object({
	id: z.string(),
	clientId: z.string(),
	userId: z.string(),
	referenceId: z.union([z.literal(""), z.null()]).optional(),
	scopes: z.array(z.string()),
	resources: z.array(z.string()).nullish(),
	requestedUserInfoClaims: z.array(z.string()).nullish(),
	createdAt: z.date(),
	updatedAt: z.date(),
});
const consentScopeSchema = consentSchema.pick({ userId: true, clientId: true });

type ConsentAttempt = {
	userId: string;
	clientId: string;
	staged?: ApprovedConsent;
};
const consentAttempt = new AsyncLocalStorage<ConsentAttempt>();

export function withDeferredMcpConsent(
	adapter: DBAdapter,
	hasGrant: (userId: string, clientId: string) => boolean,
): DBAdapter {
	function stage(data: unknown, replacing: boolean) {
		const attempt = consentAttempt.getStore();
		if (!attempt)
			throw new APIError("BAD_REQUEST", {
				message: "Choose the connections on the consent page.",
			});
		const consent = consentSchema.parse(data);
		if (
			attempt.staged ||
			attempt.userId !== consent.userId ||
			attempt.clientId !== consent.clientId
		)
			throw new Error("Unexpected OAuth consent");
		attempt.staged = { consent, replacing };
		return consent;
	}

	return {
		...adapter,
		async create<T extends Record<string, unknown>, R = T>(
			input: Parameters<DBAdapter["create"]>[0],
		): Promise<R> {
			if (input.model !== "oauthConsent")
				return adapter.create<Record<string, unknown>, R>(input);
			return stage({ ...input.data, id: randomUUID() }, false) as R;
		},
		async update<T>(
			input: Parameters<DBAdapter["update"]>[0],
		): Promise<T | null> {
			if (input.model !== "oauthConsent") return adapter.update<T>(input);
			const previous = await adapter.findOne<Record<string, unknown>>(input);
			if (!previous) return null;
			return stage({ ...previous, ...input.update }, true) as T;
		},
		async findOne<T>(
			input: Parameters<DBAdapter["findOne"]>[0],
		): Promise<T | null> {
			if (input.model !== "oauthConsent") return adapter.findOne<T>(input);
			const attempt = consentAttempt.getStore();
			// Better Auth re-reads the consent while issuing the authorization code.
			const staged = attempt?.staged?.consent;
			if (
				staged &&
				input.where.every(
					({ field, value, operator }) =>
						(!operator || operator === "eq") &&
						(staged[field as keyof typeof staged] ?? null) === value,
				)
			)
				return staged as T;
			const found = await adapter.findOne<T>(input);
			if (attempt || !found) return found;
			const { success, data } = consentScopeSchema.safeParse(found);
			// A consent recorded before grants were required must prompt again.
			return success && hasGrant(data.userId, data.clientId) ? found : null;
		},
	};
}

export async function approveMcpConsent(
	auth: Auth,
	scope: { userId: string; clientId: string },
	oauthQuery: string,
	request: Request,
) {
	const params = new URLSearchParams(oauthQuery);
	const redirectUri = params.get("redirect_uri");
	const expected = redirectUri && URL.parse(redirectUri);
	if (!expected) return;
	const attempt: ConsentAttempt = { ...scope };
	const headers = new Headers(request.headers);
	headers.delete("content-length");
	headers.set("accept", "application/json");
	const decision = new Request(
		new URL("/api/auth/oauth2/consent", request.url),
		{
			method: "POST",
			headers,
			body: JSON.stringify({ accept: true, oauth_query: oauthQuery }),
		},
	);
	const response = await consentAttempt.run(attempt, () =>
		auth.handler(decision),
	);
	if (!response.ok || !attempt.staged) return;
	const { success, data } = z
		.object({
			redirect: z.literal(true),
			url: z.url(),
		})
		.safeParse(await response.json());
	if (!success) return;
	const callback = new URL(data.url);
	const code = callback.searchParams.get("code");
	const issuer = callback.searchParams.get("iss");
	if (!code || !issuer || expected.searchParams.get("code") === code) return;
	// Match the callback Better Auth issues for a successful authorization code.
	expected.searchParams.set("code", code);
	const state = params.get("state");
	if (state) expected.searchParams.set("state", state);
	expected.searchParams.set("iss", issuer);
	if (callback.href !== expected.href) return;
	return { ...attempt.staged, url: data.url };
}
