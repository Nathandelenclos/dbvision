import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { type Session, sessionQuery } from "../auth/index.ts";
import {
	AiSettingsPage,
	AiSettingsRequired,
	useLlmConfigured,
} from "./index.ts";

const saved = {
	configured: true,
	hasKey: true,
	provider: "openai",
	model: "test-model",
	baseUrl: null,
};
const empty = {
	configured: false,
	hasKey: false,
	provider: null,
	model: null,
	baseUrl: null,
};

function AiEntryPoint() {
	return useLlmConfigured() ? <p>AI is available</p> : <AiSettingsRequired />;
}

function visit(settings: object = saved) {
	const requests = vi.fn(async (_url: string, _init?: RequestInit) =>
		Response.json(settings),
	);
	vi.stubGlobal("fetch", requests);
	const queryClient = new QueryClient();
	queryClient.setQueryData(sessionQuery.queryKey, {
		user: { id: "ada" },
	} as Session);
	render(
		<QueryClientProvider client={queryClient}>
			<AiSettingsPage userId="ada" />
			<AiEntryPoint />
		</QueryClientProvider>,
	);
	return requests;
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("shows a saved key as an empty password field and omits it from a model update", async () => {
	const requests = visit();
	const key = await screen.findByLabelText<HTMLInputElement>("API key");
	expect(key.type).toBe("password");
	expect(key.value).toBe("");
	expect(screen.getByText("A key is saved")).toBeDefined();
	expect(screen.getByText("AI is available")).toBeDefined();
	requests.mockResolvedValueOnce(Response.json({ ok: true }));
	fireEvent.change(screen.getByLabelText("Model"), {
		target: { value: "next-model" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await screen.findByText("AI settings saved.");
	expect(JSON.parse(String(requests.mock.calls[1]?.[1]?.body))).toEqual({
		provider: "openai",
		model: "next-model",
		baseUrl: null,
	});
});

it("sends a new key once and keeps it out of the field and the query cache", async () => {
	const requests = visit(empty);
	const key = await screen.findByLabelText<HTMLInputElement>("API key");
	requests.mockResolvedValueOnce(Response.json({ ok: true }));
	fireEvent.change(screen.getByLabelText("Model"), {
		target: { value: "test-model" },
	});
	fireEvent.change(key, { target: { value: "sk-secret-value" } });
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await screen.findByText("AI settings saved.");
	expect(JSON.parse(String(requests.mock.calls[1]?.[1]?.body)).apiKey).toBe(
		"sk-secret-value",
	);
	expect(key.value).toBe("");
	expect(document.body.innerHTML).not.toContain("sk-secret-value");
	expect(screen.getByText("A key is saved")).toBeDefined();
});

it("shows the base URL only for OpenAI-compatible providers", async () => {
	visit();
	const provider = await screen.findByLabelText("Provider");
	expect(screen.queryByLabelText("Base URL")).toBeNull();
	fireEvent.change(provider, { target: { value: "openai-compatible" } });
	expect(screen.getByLabelText("Base URL")).toBeDefined();
	fireEvent.change(provider, { target: { value: "anthropic" } });
	expect(screen.queryByLabelText("Base URL")).toBeNull();
});

it.each([
	["key-required", 400, "API key", "Enter an API key to save these settings."],
	[
		"provider-changed",
		409,
		"API key",
		"Enter a new API key when changing providers.",
	],
	[
		"invalid-base-url",
		400,
		"Base URL",
		"Use an allowed HTTP or HTTPS base URL.",
	],
])(
	"links the %s refusal to its field",
	async (code, status, label, message) => {
		const requests = visit({
			...saved,
			provider: "openai-compatible",
			baseUrl: "https://provider.example/v1",
		});
		await screen.findByLabelText("Base URL");
		requests.mockResolvedValueOnce(Response.json({ error: code }, { status }));
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		const error = await screen.findByText(message);
		const field = screen.getByLabelText(label);
		expect(field.getAttribute("aria-invalid")).toBe("true");
		expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(
			error.id,
		);
		await waitFor(() => expect(document.activeElement).toBe(field));
	},
);

it.each([
	[{ ok: true }, "Provider test passed."],
	[
		{ ok: false, message: "The provider rejected the API key." },
		"The provider rejected the API key.",
	],
])(
	"shows the result of testing the saved settings",
	async (result, message) => {
		const requests = visit();
		const test = await screen.findByRole("button", { name: "Test" });
		requests.mockResolvedValueOnce(Response.json(result));
		fireEvent.click(test);
		expect(await screen.findByText(message)).toBeDefined();
		expect(requests.mock.calls[1]?.[0]).toBe("/api/llm-settings/test");
		expect(requests.mock.calls[1]?.[1]).toMatchObject({ method: "POST" });
	},
);

it("removes the saved settings only after confirmation and disables the AI entry point", async () => {
	const requests = visit();
	const remove = await screen.findByRole("button", { name: "Remove" });
	const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false);
	fireEvent.click(remove);
	expect(requests).toHaveBeenCalledTimes(1);
	confirm.mockReturnValueOnce(true);
	requests.mockResolvedValueOnce(new Response(null, { status: 204 }));
	fireEvent.click(remove);
	expect(await screen.findByText("AI settings removed.")).toBeDefined();
	expect(requests.mock.calls[1]?.[1]).toMatchObject({ method: "DELETE" });
	expect(screen.queryByText("A key is saved")).toBeNull();
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Test" }).disabled,
	).toBe(true);
	expect(
		screen.getByRole("link", { name: "Configure AI" }).getAttribute("href"),
	).toBe("/settings/ai");
});

it("links to settings when the user has not configured AI", async () => {
	visit(empty);
	expect(
		await screen.findByRole("link", { name: "Configure AI" }),
	).toBeDefined();
	expect(await screen.findByLabelText("API key")).toBeDefined();
	expect(screen.queryByText("A key is saved")).toBeNull();
});
