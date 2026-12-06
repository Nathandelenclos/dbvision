import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	RouterContextProvider,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Toaster } from "../../components/ui/sonner.tsx";
import { createAppRouter } from "../../router.tsx";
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
	const { configured, isPending } = useLlmConfigured();
	if (isPending || configured === undefined) return null;
	return configured ? <p>AI is available</p> : <AiSettingsRequired />;
}

function visit(
	settings: object | Promise<object> = saved,
	history = createMemoryHistory({ initialEntries: ["/settings/ai"] }),
) {
	const requests = vi.fn(async (_url: string, _init?: RequestInit) =>
		Response.json(await settings),
	);
	vi.stubGlobal("fetch", requests);
	const queryClient = new QueryClient();
	queryClient.setQueryData(sessionQuery.queryKey, {
		user: { id: "ada" },
	} as Session);
	const router = createAppRouter(queryClient, history);
	render(
		<QueryClientProvider client={queryClient}>
			<RouterContextProvider router={router}>
				<AiSettingsPage userId="ada" />
				<AiEntryPoint />
				<Toaster />
			</RouterContextProvider>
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

it("trims a new key before sending it and clears the field", async () => {
	const requests = visit(empty);
	const key = await screen.findByLabelText<HTMLInputElement>("API key");
	requests.mockResolvedValueOnce(Response.json({ ok: true }));
	fireEvent.change(screen.getByLabelText("Model"), {
		target: { value: "test-model" },
	});
	const apiKey = crypto.randomUUID();
	fireEvent.change(key, { target: { value: `  ${apiKey}  ` } });
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await screen.findByText("AI settings saved.");
	expect(JSON.parse(String(requests.mock.calls[1]?.[1]?.body)).apiKey).toBe(
		apiKey,
	);
	expect(key.value).toBe("");
	expect(document.body.innerHTML).not.toContain(apiKey);
	expect(await screen.findByText("A key is saved")).toBeDefined();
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
		if (!result.ok) expect(screen.getByRole("alert").textContent).toBe(message);
		await waitFor(() => expect(document.activeElement).toBe(test));
		expect(requests.mock.calls[1]?.[0]).toBe("/api/llm-settings/test");
		expect(requests.mock.calls[1]?.[1]).toMatchObject({ method: "POST" });
	},
);

it("removes the saved settings only after confirmation and disables the AI entry point", async () => {
	const requests = visit();
	const remove = await screen.findByRole("button", { name: "Remove" });
	fireEvent.click(remove);
	const dialog = await screen.findByRole("alertdialog", {
		name: "Remove AI settings?",
	});
	fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
	expect(requests).toHaveBeenCalledTimes(1);
	requests.mockResolvedValueOnce(new Response(null, { status: 204 }));
	fireEvent.click(remove);
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Remove",
		}),
	);
	expect(await screen.findByText("AI settings removed.")).toBeDefined();
	expect(requests.mock.calls[1]?.[1]).toMatchObject({ method: "DELETE" });
	expect(screen.queryByText("A key is saved")).toBeNull();
	await waitFor(() =>
		expect(document.activeElement).toBe(screen.getByLabelText("Provider")),
	);
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Test" }).disabled,
	).toBe(true);
	expect(
		screen.getByRole("link", { name: "Configure AI" }).getAttribute("href"),
	).toBe("/settings/ai");
});

it("links to settings when the user has not configured AI", async () => {
	const { promise, resolve } = Promise.withResolvers<typeof empty>();
	visit(promise);
	expect(screen.getByRole("status").textContent).toBe("Loading AI settings…");
	expect(screen.queryByRole("link", { name: "Configure AI" })).toBeNull();
	expect(screen.queryByText("AI is available")).toBeNull();
	resolve(empty);
	expect(
		await screen.findByRole("link", { name: "Configure AI" }),
	).toBeDefined();
	expect(await screen.findByLabelText("API key")).toBeDefined();
	expect(screen.queryByText("A key is saved")).toBeNull();
});

it.each([
	["/settings/ai", "Back to home", "/"],
	["/", "Configure AI", "/settings/ai"],
])("navigates from %s through the router", async (from, label, to) => {
	const history = createMemoryHistory({ initialEntries: [from] });
	visit(empty, history);
	fireEvent.click(await screen.findByRole("link", { name: label }));
	await waitFor(() => expect(history.location.pathname).toBe(to));
});

it("explains why testing is disabled before saving a provider", async () => {
	visit(empty);
	const test = await screen.findByRole<HTMLButtonElement>("button", {
		name: "Test",
	});
	expect(test.disabled).toBe(true);
	const hint = document.getElementById(
		test.getAttribute("aria-describedby") ?? "",
	);
	expect(hint?.textContent).toBe(
		"Save your provider settings and API key before testing.",
	);
});

it("updates the model example and explains which settings an enabled test uses", async () => {
	visit();
	const provider = await screen.findByLabelText("Provider");
	expect(screen.getByText("gpt-4.1-mini")).toBeDefined();
	for (const [value, example] of [
		["anthropic", "claude-sonnet-4-5"],
		["mistral", "mistral-small-latest"],
		["openai-compatible", "llama3.2"],
	] as const) {
		fireEvent.change(provider, { target: { value } });
		expect(screen.getByText(example)).toBeDefined();
	}
	const test = screen.getByRole<HTMLButtonElement>("button", { name: "Test" });
	expect(test.disabled).toBe(false);
	const hint = document.getElementById(
		test.getAttribute("aria-describedby") ?? "",
	);
	expect(hint?.textContent).toBe("Test uses the saved settings.");
});
