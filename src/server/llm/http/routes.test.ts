import { randomBytes } from "node:crypto";
import { afterEach, assert, expect, it, vi } from "vitest";
import { llmKeyAssociatedData } from "../../crypto/llm-key-context.ts";
import { createSecretBox } from "../../crypto/secret-box.ts";
import {
	cookieFrom,
	credentials,
	send,
	signUp,
	startApp,
} from "../../testing/app.ts";

const path = "/api/llm-settings";
const apiKey = "test-key-not-real";
const input = { provider: "openai", model: "test-model", apiKey };
const empty = {
	configured: false,
	provider: null,
	model: null,
	baseUrl: null,
	hasKey: false,
};

async function signedIn() {
	const secretBox = createSecretBox(randomBytes(32));
	const seal = vi.spyOn(secretBox, "seal");
	const app = startApp({ allowSignUp: true, secretBox });
	const owner = await signUp(app, credentials("llm-owner"));
	assert(owner.ok);
	const { user } = (await owner.json()) as { user: { id: string } };
	const cookie = cookieFrom(owner);
	return {
		app,
		secretBox,
		seal,
		userId: user.id,
		request: (method: string, body?: unknown, suffix = "") =>
			send(app, method, path + suffix, body, cookie),
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it.each([
	["GET", ""],
	["PUT", ""],
	["DELETE", ""],
	["POST", "/test"],
])("requires a session for %s /llm-settings%s", async (method, suffix) => {
	expect((await send(startApp(), method, path + suffix)).status).toBe(401);
});

it("returns only settings metadata and leaves the saved key unchanged when omitted", async () => {
	const { request, secretBox, seal, userId } = await signedIn();
	expect(await (await request("GET")).json()).toEqual(empty);
	expect(
		(await request("PUT", { provider: "openai", model: "test-model" })).status,
	).toBe(400);

	const put = await request("PUT", input);
	expect(put.status).toBe(200);
	const sealed = seal.mock.results[0]?.value;
	assert(sealed);
	expect(sealed.startsWith("v1.")).toBe(true);
	expect(sealed.includes(apiKey)).toBe(false);
	expect(secretBox.open(sealed, llmKeyAssociatedData(userId, "openai"))).toBe(
		apiKey,
	);
	expect(() =>
		secretBox.open(sealed, llmKeyAssociatedData("another-user", "openai")),
	).toThrow();
	expect(() =>
		secretBox.open(sealed, llmKeyAssociatedData(userId, "mistral")),
	).toThrow();

	expect(
		(
			await request("PUT", {
				provider: "openai",
				model: "another-model",
				baseUrl: "file:///ignored",
			})
		).status,
	).toBe(200);
	expect(seal).toHaveBeenCalledTimes(1);
	const get = await request("GET");
	expect(await get.clone().json()).toEqual({
		configured: true,
		provider: "openai",
		model: "another-model",
		baseUrl: null,
		hasKey: true,
	});

	const fetch = vi.fn(async () =>
		Response.json({
			id: "test-completion",
			choices: [
				{
					index: 0,
					message: { role: "assistant", content: "OK" },
					finish_reason: "stop",
				},
			],
		}),
	);
	vi.stubGlobal("fetch", fetch);
	const test = await request("POST", undefined, "/test");
	expect(await test.clone().json()).toEqual({ ok: true });
	expect(fetch).toHaveBeenCalledTimes(1);
	for (const response of [put, get, test]) {
		const body = await response.text();
		expect(body.includes(apiKey)).toBe(false);
		expect(body.includes(sealed)).toBe(false);
	}
});

it("requires a fresh key on provider changes and seals it for the new provider", async () => {
	const { request, secretBox, seal, userId } = await signedIn();
	await request("PUT", input);

	expect(
		(await request("PUT", { provider: "mistral", model: "test-model" })).status,
	).toBe(409);
	expect(await (await request("GET")).json()).toMatchObject({
		provider: "openai",
	});
	expect(
		(
			await request("PUT", {
				provider: "mistral",
				model: "test-model",
				apiKey: "replacement-key-not-real",
			})
		).status,
	).toBe(200);

	const sealed = seal.mock.results[1]?.value;
	assert(sealed);
	expect(secretBox.open(sealed, llmKeyAssociatedData(userId, "mistral"))).toBe(
		"replacement-key-not-real",
	);
	expect(() =>
		secretBox.open(sealed, llmKeyAssociatedData(userId, "openai")),
	).toThrow();
});

it("requires a fresh key when the compatible endpoint changes", async () => {
	const { request, seal } = await signedIn();
	const compatible = { ...input, provider: "openai-compatible" };
	expect(
		(await request("PUT", { ...compatible, baseUrl: "http://8.8.8.8/v1" }))
			.status,
	).toBe(200);
	const { apiKey: _omitted, ...withoutKey } = compatible;

	const moved = await request("PUT", {
		...withoutKey,
		baseUrl: "http://8.8.4.4/v1",
	});

	expect(moved.status).toBe(400);
	expect(await moved.json()).toEqual({ error: "key-required" });
	expect(
		(await request("PUT", { ...withoutKey, baseUrl: "http://8.8.8.8/v1" }))
			.status,
	).toBe(200);
	expect(seal).toHaveBeenCalledTimes(1);
});

it("does not let a second user read, test or delete the owner's settings", async () => {
	const { app, request } = await signedIn();
	await request("PUT", input);
	const other = await signUp(app, credentials("llm-other"));
	assert(other.ok);
	const cookie = cookieFrom(other);
	const fetch = vi.fn();
	vi.stubGlobal("fetch", fetch);

	expect(
		await (await send(app, "GET", path, undefined, cookie)).json(),
	).toEqual(empty);
	const response = await send(app, "POST", `${path}/test`, undefined, cookie);
	expect(response.status).toBe(409);
	expect(await response.json()).toEqual({ error: "llm-not-configured" });
	expect(fetch).not.toHaveBeenCalled();
	expect((await send(app, "DELETE", path, undefined, cookie)).status).toBe(204);
	expect(await (await request("GET")).json()).toMatchObject({
		configured: true,
	});

	expect((await request("DELETE")).status).toBe(204);
	expect(await (await request("GET")).json()).toEqual(empty);
});

it("rejects a private compatible endpoint without saving it", async () => {
	const { request } = await signedIn();
	const response = await request("PUT", {
		...input,
		provider: "openai-compatible",
		baseUrl: "http://127.0.0.1/v1",
	});
	expect(response.status).toBe(400);
	expect(await (await request("GET")).json()).toEqual(empty);
});

it("does not return or log provider error text that contains a credential", async () => {
	const { request, seal } = await signedIn();
	await request("PUT", input);
	const sealed = seal.mock.results[0]?.value;
	assert(sealed);
	vi.stubGlobal(
		"fetch",
		vi.fn(async () =>
			Response.json(
				{
					error: { message: `Credential ${apiKey} with ${sealed} was refused` },
				},
				{ status: 401 },
			),
		),
	);
	const log = vi.spyOn(console, "error");
	const warn = vi.spyOn(process, "emitWarning");

	const response = await request("POST", undefined, "/test");

	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		ok: false,
		message: "The provider rejected the API key.",
	});
	expect(log).not.toHaveBeenCalled();
	expect(warn).not.toHaveBeenCalled();
});
