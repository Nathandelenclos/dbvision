import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, assert, expect, it, vi } from "vitest";
import { McpClientsPage, useMcpClients } from "./index.ts";

const claude = {
	clientId: "https://claude.example/client.json",
	name: "Claude Code",
	website: "https://vendor.example/about",
	registration: "cimd",
	scopes: ["offline_access"],
	connections: [{ id: "reports", name: "Reports" }],
	authorizedAt: "2026-12-05T16:00:00.000Z",
	lastUsedAt: null,
};
const codex = {
	...claude,
	clientId: "registered-client",
	name: "Codex",
	website: "https://codex.example/about",
	registration: "dcr",
	scopes: [],
	connections: [],
	lastUsedAt: "2026-12-05T18:00:00.000Z",
};

function Settings() {
	return <McpClientsPage {...useMcpClients("ada")} />;
}

function visit(
	response: Response | Promise<Response> = Response.json([claude]),
) {
	const fetch = vi
		.fn<(url: string, init?: RequestInit) => Promise<Response>>()
		.mockImplementationOnce(async () => response);
	vi.stubGlobal("fetch", fetch);
	render(
		<QueryClientProvider client={new QueryClient()}>
			<Settings />
		</QueryClientProvider>,
	);
	return fetch;
}

async function openConfirmation() {
	const trigger = await screen.findByRole("button", {
		name: "Revoke Claude Code",
	});
	trigger.focus();
	fireEvent.click(trigger);
	const dialog = await screen.findByRole("alertdialog", {
		name: "Revoke Claude Code?",
	});
	return {
		trigger,
		dialog,
		confirm: within(dialog).getByRole("button", { name: "Revoke Claude Code" }),
	};
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("shows both registration types, hosts, permissions, connections and dates", async () => {
	visit(Response.json([claude, codex]));
	const list = await screen.findByRole("list", { name: "Authorized clients" });
	const [first, second] = within(list)
		.getAllByRole("listitem")
		.filter((item) => item.parentElement === list);
	assert(first && second);
	expect(
		within(first).getByRole("heading", { name: "Claude Code" }),
	).toBeDefined();
	const firstDetails = within(first).getByText("Protocol details");
	const secondDetails = within(second).getByText("Protocol details");
	assert(firstDetails.parentElement instanceof HTMLDetailsElement);
	assert(secondDetails.parentElement instanceof HTMLDetailsElement);
	expect(firstDetails.parentElement.open).toBe(false);
	for (const label of ["Allowed connections", "Last used"]) {
		const field = within(first).getByText(label);
		expect(field.closest("details")).toBeNull();
		expect(
			field.compareDocumentPosition(firstDetails) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	}
	firstDetails.parentElement.open = true;
	secondDetails.parentElement.open = true;
	for (const text of [
		"CIMD",
		"claude.example",
		"offline_access",
		"Reports",
		"Never",
	]) {
		expect(within(first).getByText(text)).toBeDefined();
	}
	expect(
		within(first).getByText("Granted").nextElementSibling?.querySelector("time")
			?.dateTime,
	).toBe(claude.authorizedAt);
	expect(within(second).getByRole("heading", { name: "Codex" })).toBeDefined();
	for (const text of [
		"Dynamic registration",
		"codex.example",
		"No connections",
	]) {
		expect(within(second).getByText(text)).toBeDefined();
	}
	expect(
		within(second)
			.getByText("Last used")
			.nextElementSibling?.querySelector("time")?.dateTime,
	).toBe(codex.lastUsedAt);
});

it("explains how to connect an MCP client when the list is empty", async () => {
	visit(Response.json([]));
	expect(await screen.findByText("No authorized MCP clients.")).toBeDefined();
	const endpoint = new URL("/mcp", window.location.origin).href;
	expect(screen.getByText(endpoint)).toBeDefined();
	const writeText = vi
		.fn<(text: string) => Promise<void>>()
		.mockResolvedValue(undefined);
	vi.stubGlobal(
		"navigator",
		Object.create(navigator, {
			clipboard: { value: { writeText } },
		}),
	);
	for (const [label, command] of [
		["MCP endpoint", endpoint],
		["Claude Code", `claude mcp add --transport http dbvision '${endpoint}'`],
		[
			"Codex",
			`codex mcp add dbvision --url '${endpoint}'\ncodex mcp login dbvision`,
		],
	]) {
		fireEvent.click(screen.getByRole("button", { name: `Copy ${label}` }));
		expect(writeText).toHaveBeenLastCalledWith(command);
	}
});

it("shows loading and allows a failed list request to be retried", async () => {
	const pending = Promise.withResolvers<Response>();
	const fetch = visit(pending.promise);
	fetch.mockResolvedValueOnce(Response.json([]));
	expect(screen.getByText("Loading MCP clients…")).toBeDefined();
	pending.resolve(Response.json({ error: "Unauthorized" }, { status: 401 }));
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not load MCP clients.",
	);
	fireEvent.click(screen.getByRole("button", { name: "Try again" }));
	expect(await screen.findByText("No authorized MCP clients.")).toBeDefined();
});

it("renders client-provided markup as text", async () => {
	const name = "<b>Database assistant</b>";
	visit(Response.json([{ ...claude, name }]));
	const heading = await screen.findByRole("heading", { name });
	expect(heading.querySelector("b")).toBeNull();
	expect(screen.getByRole("button", { name: `Revoke ${name}` })).toBeDefined();
});

it("never turns a client-supplied address into a link", async () => {
	visit(
		Response.json([
			{ ...codex, name: "Codex", website: "javascript:alert(1)" },
		]),
	);
	await screen.findByRole("heading", { name: "Codex" });
	expect(screen.getByText("Not provided")).toBeDefined();
	expect(screen.queryByRole("link")).toBeNull();
});

it("puts focus on Cancel and returns it to the trigger on Escape", async () => {
	const fetch = visit();
	const { trigger, dialog } = await openConfirmation();
	expect(document.activeElement).toBe(
		within(dialog).getByRole("button", { name: "Cancel" }),
	);
	fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
	await waitFor(() => expect(document.activeElement).toBe(trigger));
	expect(screen.queryByRole("alertdialog")).toBeNull();
	expect(fetch).toHaveBeenCalledTimes(1);
});

it("waits for revocation, removes the client and moves focus to the heading", async () => {
	const pending = Promise.withResolvers<Response>();
	const fetch = visit(Response.json([claude, codex]));
	fetch
		.mockReturnValueOnce(pending.promise)
		.mockResolvedValueOnce(Response.json([codex]));
	const { confirm } = await openConfirmation();

	fireEvent.click(confirm);
	await waitFor(() =>
		expect(fetch).toHaveBeenCalledWith(
			`/api/mcp/clients/${encodeURIComponent(claude.clientId)}`,
			expect.objectContaining({ method: "DELETE" }),
		),
	);
	expect(
		screen.getByRole("heading", { name: "Claude Code", hidden: true }),
	).toBeDefined();
	pending.resolve(new Response(null, { status: 204 }));

	const heading = await screen.findByRole("heading", { name: "MCP clients" });
	await waitFor(() => expect(document.activeElement).toBe(heading));
	expect(screen.queryByRole("heading", { name: "Claude Code" })).toBeNull();
	expect(screen.getByRole("heading", { name: "Codex" })).toBeDefined();
	expect(screen.getByText("Access revoked.")).toBeDefined();
	await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
});

it("keeps the confirmation open after a failed revoke and permits a retry", async () => {
	const fetch = visit();
	fetch.mockResolvedValueOnce(
		Response.json({ error: "Unavailable" }, { status: 503 }),
	);
	const { dialog, confirm } = await openConfirmation();

	fireEvent.click(confirm);
	expect((await within(dialog).findByRole("alert")).textContent).toBe(
		"Could not revoke access. Try again.",
	);
	fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
	expect(
		await screen.findByRole("heading", { name: "Claude Code" }),
	).toBeDefined();
});
