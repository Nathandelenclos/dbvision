import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { demoLimits as serverLimits } from "../../../server/demo/application/index.ts";
import { tabStorageKey } from "../../lib/workbench-storage.ts";
import { App, createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery, signUpOpenQuery } from "../auth/index.ts";
import {
	connectionQuery,
	connectionsQuery,
	type SavedConnection,
} from "../connections/index.ts";
import { llmSettingsQuery } from "../llm/index.ts";
import { structureQuery, tableQuery } from "../structure/index.ts";
import { CapabilitiesGate } from "./CapabilitiesGate.tsx";
import { capabilitiesQuery } from "./capabilities.ts";
import { demoLimits } from "./limits.ts";
import { demoRestrictionFor } from "./restrictions.ts";

const userId = "visitor";
const session = {
	user: { id: userId, email: "demo@example.test" },
} as Session;
const shop = {
	id: "shop",
	name: "Shop",
	engine: "postgres",
	aiDataMode: "schema",
	host: "postgres",
	port: 5432,
	database: "shop",
	file: null,
} as SavedConnection;
const request = vi.fn(async (_url: string) => Response.json({}));

function visit(
	path: string,
	{ demo, signedIn = true }: { demo: boolean; signedIn?: boolean },
) {
	request.mockClear();
	vi.stubGlobal("fetch", request);
	vi.stubGlobal(
		"matchMedia",
		vi.fn(() => ({
			matches: false,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
		})),
	);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	Object.defineProperty(Element.prototype, "scrollIntoView", {
		configurable: true,
		value: vi.fn(),
	});
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Infinity, retry: false } },
	});
	queryClient.setQueryData(capabilitiesQuery.queryKey, { demoMode: demo });
	queryClient.setQueryData(sessionQuery.queryKey, signedIn ? session : null);
	queryClient.setQueryData(signUpOpenQuery.queryKey, false);
	queryClient.setQueryData(connectionsQuery(userId).queryKey, [shop]);
	queryClient.setQueryData(connectionQuery(userId, "shop").queryKey, {
		...shop,
		user: "dbvision_reader",
		ssl: null,
		hasPassword: true,
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
	});
	queryClient.setQueryData(llmSettingsQuery(userId).queryKey, {
		configured: false,
		provider: null,
		model: null,
		baseUrl: null,
		hasKey: false,
	});
	queryClient.setQueryData(structureQuery(userId, "shop").queryKey, {
		schemas: [{ name: "public", tables: [] }],
	});
	queryClient.setQueryData(
		tableQuery(userId, "shop", "public", "orders").queryKey,
		{
			name: "orders",
			kind: "base table",
			estimatedRows: 10,
			columns: [],
			primaryKey: [],
			indexes: [],
			foreignKeys: [],
		},
	);
	const router = createAppRouter(
		queryClient,
		createMemoryHistory({ initialEntries: [path] }),
	);
	return {
		router,
		queryClient,
		...render(<App queryClient={queryClient} router={router} />),
	};
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("capabilities", () => {
	test("reads the demo flag from the server once", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ demoMode: true })),
		);
		const queryClient = new QueryClient();

		expect(await queryClient.fetchQuery(capabilitiesQuery)).toEqual({
			demoMode: true,
		});
		expect(await queryClient.fetchQuery(capabilitiesQuery)).toEqual({
			demoMode: true,
		});
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledWith(
			expect.stringContaining("/api/capabilities"),
			expect.anything(),
		);
	});

	test("reports failure when the server does not answer", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(null, { status: 502 })),
		);
		await expect(
			new QueryClient().fetchQuery(capabilitiesQuery),
		).rejects.toThrow("Could not reach the server.");
	});

	test("keeps the app behind a retry action until the capabilities load", async () => {
		const getCapabilities = vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 502 }))
			.mockResolvedValueOnce(Response.json({ demoMode: true }));
		vi.stubGlobal("fetch", getCapabilities);
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		render(
			<CapabilitiesGate queryClient={queryClient}>
				<p>Signed-in app</p>
			</CapabilitiesGate>,
		);

		expect(screen.getByRole("status").textContent).toContain("Loading");
		expect(await screen.findByRole("alert")).toBeDefined();
		expect(screen.queryByText("Signed-in app")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Signed-in app")).toBeDefined();
		expect(queryClient.getQueryData(capabilitiesQuery.queryKey)).toEqual({
			demoMode: true,
		});
		expect(getCapabilities).toHaveBeenCalledTimes(2);
	});

	test("shows the caps the server enforces on a demo", () => {
		expect(demoLimits).toEqual({
			maxRows: serverLimits.maxRows,
			queryTimeoutMs: serverLimits.queryTimeoutMs,
		});
	});

	test("lists the pages a demo turns off", () => {
		expect(demoRestrictionFor("/connections/new")).toBe(
			"connection-management",
		);
		expect(demoRestrictionFor("/connections/shop/edit")).toBe(
			"connection-management",
		);
		expect(demoRestrictionFor("/connections/shop/chat/")).toBe("chat");
		expect(demoRestrictionFor("/settings/ai")).toBe("ai-settings");
		expect(demoRestrictionFor("/settings/mcp-clients")).toBe("mcp");
		expect(demoRestrictionFor("/settings/account")).toBeUndefined();
		expect(demoRestrictionFor("/connections/shop/sql")).toBeUndefined();
		expect(
			demoRestrictionFor("/connections/shop/tables/public/chat"),
		).toBeUndefined();
	});
});

describe("public demo banner", () => {
	test("shows on the sign-in page of a demo", async () => {
		visit("/login", { demo: true, signedIn: false });

		const banner = await screen.findByRole("region", { name: "Public demo" });
		expect(banner.textContent).toContain("shared with everyone");
		expect(banner.textContent).toContain(
			"resets every hour and signs everyone out",
		);
		expect(banner.textContent).toContain(
			"AI, MCP and connection management are turned off",
		);
		expect(
			screen.getByRole("heading", { name: "Sign in to DBVision" }),
		).toBeDefined();
	});

	test("stays out of a regular sign-in page", async () => {
		visit("/login", { demo: false, signedIn: false });

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		expect(screen.queryByRole("region", { name: "Public demo" })).toBeNull();
	});

	test("shows above the signed-in workbench of a demo only", async () => {
		const demo = visit("/", { demo: true });
		const banner = await screen.findByRole("region", { name: "Public demo" });
		expect(
			banner.compareDocumentPosition(
				screen.getByRole("navigation", { name: "Workbench" }),
			) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		demo.unmount();

		visit("/", { demo: false });
		await screen.findByRole("navigation", { name: "Workbench" });
		expect(screen.queryByRole("region", { name: "Public demo" })).toBeNull();
	});
});

describe("turned off features", () => {
	test("a demo hides the links and commands of AI, chat and MCP", async () => {
		visit("/connections/shop", { demo: true });
		const nav = await screen.findByRole("navigation", { name: "Workbench" });

		expect(within(nav).getByRole("link", { name: "SQL" })).toBeDefined();
		for (const name of ["AI settings", "MCP clients", "Chat"]) {
			expect(within(nav).queryByRole("link", { name })).toBeNull();
			expect(within(nav).queryByRole("button", { name })).toBeNull();
		}
		expect(screen.queryByRole("link", { name: "Open chat" })).toBeNull();
		expect(
			screen.getAllByRole("link", { name: "Open SQL editor" })[0],
		).toBeDefined();

		fireEvent.keyDown(document, { key: "k", ctrlKey: true });
		const palette = await screen.findByRole("dialog", {
			name: "Command palette",
		});
		expect(within(palette).getByRole("option", { name: "SQL" })).toBeDefined();
		for (const name of ["AI settings", "MCP clients", "Chat"]) {
			expect(within(palette).queryByRole("option", { name })).toBeNull();
		}
	});

	test("a regular instance keeps every link and command", async () => {
		visit("/connections/shop", { demo: false });
		const nav = await screen.findByRole("navigation", { name: "Workbench" });

		for (const name of ["AI settings", "MCP clients", "Chat"]) {
			expect(within(nav).getByRole("link", { name })).toBeDefined();
		}
		fireEvent.keyDown(document, { key: "k", ctrlKey: true });
		const palette = await screen.findByRole("dialog", {
			name: "Command palette",
		});
		expect(within(palette).getByRole("option", { name: "Chat" })).toBeDefined();
	});

	test.each([
		["/connections/new", "Connection management is turned off"],
		["/connections/shop/edit", "Connection management is turned off"],
		["/settings/ai", "AI settings are turned off"],
		["/SETTINGS/AI", "AI settings are turned off"],
		["/settings/mcp-clients", "MCP access is turned off"],
		["/connections/shop/chat", "Chat is turned off"],
		["/connections/shop/CHAT", "Chat is turned off"],
		["/consent", "MCP access is turned off"],
		["/signup", "Sign-up is turned off"],
	])("a direct link to %s explains itself in a demo", async (path, title) => {
		visit(path, { demo: true });

		expect(
			await screen.findByRole("heading", { name: title, level: 1 }),
		).toBeDefined();
		expect(screen.getByRole("link", { name: "Back to home" })).toBeDefined();
		// The page never mounted, so nothing asked the server for what it refuses.
		expect(request).not.toHaveBeenCalled();
	});

	test("keeps disabled views out of open tabs, including previously saved tabs", async () => {
		localStorage.setItem(
			tabStorageKey(userId, "shop"),
			JSON.stringify([
				{
					kind: "chat",
					id: "chat:new",
					title: "Chat",
					href: "/connections/shop/chat",
				},
				{
					kind: "sql",
					id: "sql:1",
					title: "SQL",
					href: "/connections/shop/sql",
				},
			]),
		);
		visit("/connections/shop/chat", { demo: true });

		await screen.findByRole("heading", { name: "Chat is turned off" });
		expect(screen.queryByRole("link", { name: "Chat tab" })).toBeNull();
		expect(screen.getByRole("link", { name: "SQL tab" })).toBeDefined();
	});

	test("a regular instance still opens AI settings", async () => {
		visit("/settings/ai", { demo: false });

		expect(await screen.findByLabelText("API key")).toBeDefined();
		expect(screen.queryByText("AI settings are turned off")).toBeNull();
	});

	test("an instance with closed sign-up still redirects visitors to sign-in", async () => {
		visit("/signup", { demo: false, signedIn: false });

		expect(
			await screen.findByRole("heading", { name: "Sign in to DBVision" }),
		).toBeDefined();
	});

	test("the connection list loses its actions in a demo and says why", async () => {
		const demo = visit("/connections", { demo: true });
		await screen.findByRole("link", { name: "Shop" });

		expect(screen.queryByRole("link", { name: /New connection/ })).toBeNull();
		expect(
			screen.queryByRole("button", { name: "Actions for Shop" }),
		).toBeNull();
		expect(screen.queryByText(/AI sees/)).toBeNull();
		expect(
			screen.getByText(
				/Adding, editing, testing and deleting connections is turned off/,
			),
		).toBeDefined();
		demo.unmount();

		visit("/connections", { demo: false });
		expect(
			await screen.findByRole("link", { name: /New connection/ }),
		).toBeDefined();
		expect(
			screen.getByRole("button", { name: "Actions for Shop" }),
		).toBeDefined();
		expect(screen.getByText("AI sees: schema only")).toBeDefined();
	});

	test("the home page lists what is turned off instead of the setup steps", async () => {
		const demo = visit("/", { demo: true });
		const aside = await screen.findByRole("complementary", {
			name: "Turned off in the demo",
		});

		expect(aside.textContent).toContain(
			"chat, SQL generation and chart suggestions",
		);
		expect(aside.textContent).toContain("MCP clients");
		expect(screen.queryByRole("link", { name: "Add an API key" })).toBeNull();
		expect(screen.queryByRole("link", { name: /New connection/ })).toBeNull();
		demo.unmount();

		visit("/", { demo: false });
		expect(
			await screen.findByRole("link", { name: "Add an API key" }),
		).toBeDefined();
	});

	test("the explorer has no refresh button in a demo", async () => {
		const demo = visit("/connections/shop", { demo: true });
		await screen.findByRole("navigation", { name: "Workbench" });
		expect(
			screen.queryByRole("button", { name: "Refresh structure" }),
		).toBeNull();
		expect(screen.getByText("Refresh is off in the demo.")).toBeDefined();
		demo.unmount();

		visit("/connections/shop", { demo: false });
		expect(
			await screen.findByRole("button", { name: "Refresh structure" }),
		).toBeDefined();
	});

	test("the account page explains why account changes are off", async () => {
		const demo = visit("/settings/account", { demo: true });
		await screen.findByRole("heading", { name: "Account and appearance" });
		expect(
			screen.getByText(/changing its email, password or profile is turned off/),
		).toBeDefined();
		demo.unmount();

		visit("/settings/account", { demo: false });
		await screen.findByRole("heading", { name: "Account and appearance" });
		expect(screen.queryByText(/is turned off/)).toBeNull();
	});

	test("table data tells demo visitors why chart suggestions are unavailable", async () => {
		await request.withImplementation(
			async () => Response.json({ columns: [], rows: [], hasMore: false }),
			async () => {
				visit("/connections/shop/tables/public/orders/data", { demo: true });

				expect(
					await screen.findByText(/Chart suggestions need an AI key/),
				).toBeDefined();
				expect(
					screen.queryByRole("button", { name: "Suggest charts" }),
				).toBeNull();
			},
		);
	});
});
