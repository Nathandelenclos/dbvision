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
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "../../components/ui/sonner.tsx";
import { createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery } from "../auth/index.ts";
import { HomePage } from "./index.ts";

const session = { user: { id: "ada", email: "ada@example.com" } } as Session;
const reporting = {
	id: "reporting-id",
	name: "Reporting",
	engine: "postgres",
	aiDataMode: "samples",
	host: "reports.example.com",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "disable",
	file: null,
	hasPassword: false,
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
};

function serve({
	connections = [] as unknown[],
	configured = false,
	saveCreates = false,
} = {}) {
	let list = connections;
	const requests = vi.fn(async (url: string, init?: RequestInit) => {
		if (url === "/api/connections" && init?.method === "POST") {
			if (saveCreates) list = [reporting];
			return Response.json(reporting, { status: 201 });
		}
		if (url === "/api/connections") return Response.json(list);
		if (url === "/api/engines") return Response.json(["postgres", "sqlite"]);
		if (url === "/api/llm-settings") {
			return Response.json({
				configured,
				provider: configured ? "openai" : null,
				model: null,
				baseUrl: null,
				hasKey: configured,
			});
		}
		return new Response(null, { status: 404 });
	});
	vi.stubGlobal("fetch", requests);
	return requests;
}

function renderHome() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Infinity, retry: false } },
	});
	queryClient.setQueryData(sessionQuery.queryKey, session);
	const router = createAppRouter(queryClient, createMemoryHistory());
	return render(<HomePage userId="ada" email="ada@example.com" />, {
		wrapper: ({ children }) => (
			<QueryClientProvider client={queryClient}>
				<RouterContextProvider router={router}>
					{children}
					<Toaster />
				</RouterContextProvider>
			</QueryClientProvider>
		),
	});
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("home", () => {
	it("makes the connection form the first-run state, beside the next steps", async () => {
		serve();
		renderHome();

		expect(
			await screen.findByRole("heading", { name: "Add your first connection" }),
		).toBeDefined();
		expect(
			screen.getByRole("heading", { level: 1, name: "DBVision" }),
		).toBeDefined();
		expect(screen.getByText("Signed in as ada@example.com")).toBeDefined();
		expect(await screen.findByLabelText("Name *")).toBeDefined();
		expect(screen.queryByRole("link", { name: "New connection" })).toBeNull();
		const next = screen.getByRole("complementary", { name: "Next steps" });
		expect(within(next).getByRole("heading", { name: "AI key" })).toBeDefined();
		expect(
			within(next).getByRole("heading", { name: "MCP clients" }),
		).toBeDefined();
	});

	it("says the AI key is not set and links to where to add it", async () => {
		serve({ configured: false });
		renderHome();

		const next = await screen.findByRole("complementary", {
			name: "Next steps",
		});
		expect(await within(next).findByText("Not set")).toBeDefined();
		expect(
			within(next)
				.getByRole("link", { name: "Add an API key" })
				.getAttribute("href"),
		).toBe("/settings/ai");
	});

	it("says the AI key is configured and links to its settings", async () => {
		serve({ connections: [reporting], configured: true });
		renderHome();

		const next = await screen.findByRole("complementary", {
			name: "Next steps",
		});
		expect(await within(next).findByText("Configured")).toBeDefined();
		expect(
			within(next)
				.getByRole("link", { name: "Manage the AI key" })
				.getAttribute("href"),
		).toBe("/settings/ai");
	});

	it("builds the MCP commands from the address of this instance and copies one", async () => {
		serve();
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		renderHome();
		const endpoint = `${window.location.origin}/mcp`;

		const claude = `claude mcp add --transport http dbvision ${endpoint}`;
		expect(await screen.findByText(claude)).toBeDefined();
		expect(
			screen.getByText(`codex mcp add dbvision --url ${endpoint}`),
		).toBeDefined();
		fireEvent.click(
			screen.getByRole("button", { name: "Copy the Claude Code command" }),
		);

		await waitFor(() => expect(writeText).toHaveBeenCalledWith(claude));
		expect(
			await screen.findAllByText("Copied the Claude Code command"),
		).not.toHaveLength(0);
	});

	it("tells the user when copying is not possible", async () => {
		serve();
		vi.stubGlobal("navigator", {
			...navigator,
			clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
		});
		renderHome();

		fireEvent.click(
			await screen.findByRole("button", { name: "Copy the Codex command" }),
		);

		expect(
			await screen.findAllByText(
				"Could not copy. Select the command and copy it by hand.",
			),
		).not.toHaveLength(0);
	});

	it("lists the connections instead of the form once there is one", async () => {
		serve({ connections: [reporting] });
		renderHome();

		expect(
			(await screen.findByRole("link", { name: "Reporting" })).getAttribute(
				"href",
			),
		).toBe("/connections/reporting-id");
		expect(
			screen.getByRole("heading", { name: "Your connections" }),
		).toBeDefined();
		expect(
			screen.getByRole("link", { name: "New connection" }).getAttribute("href"),
		).toBe("/connections/new");
		expect(screen.queryByLabelText("Name *")).toBeNull();
	});

	it("shows the new connection in the list after the first one is saved", async () => {
		serve({ saveCreates: true });
		renderHome();
		const url = await screen.findByLabelText("Connection URL", {
			exact: false,
		});
		fireEvent.paste(url, {
			clipboardData: {
				getData: () => "postgres://reader@reports.example.com:5432/shop",
			},
		});
		await waitFor(() =>
			expect((screen.getByLabelText("Host *") as HTMLInputElement).value).toBe(
				"reports.example.com",
			),
		);
		fireEvent.change(screen.getByLabelText("Name *"), {
			target: { value: "Reporting" },
		});

		fireEvent.click(screen.getByRole("button", { name: "Save connection" }));

		expect(
			await screen.findByRole("link", { name: "Reporting" }),
		).toBeDefined();
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("heading", { name: "DBVision" }),
			),
		);
		expect(
			screen.getByRole("heading", { name: "Your connections" }),
		).toBeDefined();
	});
});
