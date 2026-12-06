import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App, createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery, signUpOpenQuery } from "../auth/index.ts";
import {
	connectionQuery,
	connectionsQuery,
	type SavedConnection,
} from "../connections/index.ts";
import { llmSettingsQuery } from "../llm/index.ts";
import { structureQuery, tableQuery } from "../structure/index.ts";
import { tabStorageKey } from "./tabs.ts";

const userId = "analyst";
const connectionId = "reporting";
const workspace = "/connections/reporting";
const orders = `${workspace}/tables/public/orders`;
const accounts = `${workspace}/tables/public/accounts`;
const session = {
	user: { id: userId, email: "analyst@example.test" },
} as Session;
const request = vi.fn(async (_url: string) => Response.json({}));
const reportingConnection = {
	id: connectionId,
	name: "Reporting",
	engine: "postgres",
	aiDataMode: "samples",
	host: "db.example",
	port: 5432,
	database: "shop",
	file: null,
} as SavedConnection;

function setViewport(mobile = false) {
	vi.stubGlobal(
		"matchMedia",
		vi.fn((media: string) => ({
			matches: mobile && media.includes("48rem"),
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
}

function visit(path: string, signedIn = true) {
	request.mockClear();
	vi.stubGlobal("fetch", request);
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Infinity, retry: false } },
	});
	queryClient.setQueryData(sessionQuery.queryKey, signedIn ? session : null);
	queryClient.setQueryData(signUpOpenQuery.queryKey, false);
	queryClient.setQueryData(connectionQuery(userId, connectionId).queryKey, {
		id: connectionId,
		name: "Reporting",
		engine: "sqlite",
		aiDataMode: "schema",
		host: null,
		port: null,
		database: null,
		user: null,
		ssl: null,
		file: "reporting.sqlite",
		hasPassword: false,
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
	});
	// The shell reads the connections and the home page the AI settings, both cached here.
	queryClient.setQueryData(connectionsQuery(userId).queryKey, [
		reportingConnection,
	]);
	queryClient.setQueryData(llmSettingsQuery(userId).queryKey, {
		configured: false,
		provider: null,
		model: null,
		baseUrl: null,
		hasKey: false,
	});
	queryClient.setQueryData(structureQuery(userId, connectionId).queryKey, {
		schemas: [
			{
				name: "public",
				tables: ["accounts", "orders"].map((name) => ({
					name,
					kind: "base table" as const,
					estimatedRows: null,
				})),
			},
		],
	});
	for (const name of ["accounts", "orders"]) {
		queryClient.setQueryData(
			tableQuery(userId, connectionId, "public", name).queryKey,
			{
				name,
				kind: "base table",
				columns: [],
				primaryKey: [],
				indexes: [],
				foreignKeys: [],
				estimatedRows: null,
			},
		);
	}
	const history = createMemoryHistory({ initialEntries: [path] });
	const router = createAppRouter(queryClient, history);
	const app = render(<App queryClient={queryClient} router={router} />);
	return { router, queryClient, ...app };
}

afterEach(() => {
	cleanup();
	localStorage.clear();
	document.documentElement.classList.remove("dark");
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test("provides navigation, a working skip link, and stays outside login and consent", async () => {
	const home = visit("/");
	const nav = await screen.findByRole("navigation", { name: "Workbench" });
	expect(
		within(nav)
			.getByRole("link", { name: "Home" })
			.getAttribute("aria-current"),
	).toBe("page");
	expect(
		within(nav)
			.getByRole("button", { name: "SQL" })
			.getAttribute("aria-disabled"),
	).toBe("true");
	expect(screen.getByRole("complementary", { name: "Explorer" })).toBeDefined();
	const skip = screen.getByRole("link", { name: "Skip to content" });
	skip.focus();
	fireEvent.click(skip);
	expect(document.activeElement?.id).toBe("workbench-content");
	expect(home.router.state.location.hash).toBe("");
	expect(request).not.toHaveBeenCalled();
	home.unmount();

	const login = visit("/login", false);
	expect(
		await screen.findByRole("heading", { name: "Sign in to DBVision" }),
	).toBeDefined();
	expect(screen.queryByRole("navigation", { name: "Workbench" })).toBeNull();
	login.unmount();

	visit("/consent");
	await screen.findByRole("heading", { name: "Authorize an MCP client" });
	expect(screen.queryByRole("navigation", { name: "Workbench" })).toBeNull();
});

test("reopens tabs on reload and follows the URL when a tab closes", async () => {
	const app = visit(orders);
	await screen.findByRole("heading", { name: "public.orders" });
	await act(() => app.router.navigate({ href: accounts }));
	const nav = await screen.findByRole("navigation", { name: "Open tabs" });
	expect(
		within(nav)
			.getByRole("link", { name: "public.accounts tab" })
			.getAttribute("aria-current"),
	).toBe("page");
	expect(
		within(nav)
			.getByRole("link", { name: "public.orders tab" })
			.getAttribute("aria-current"),
	).toBeNull();
	expect(document.title).toBe("public.accounts | DBVision");
	expect(
		JSON.parse(
			localStorage.getItem(tabStorageKey(userId, connectionId)) ?? "[]",
		),
	).toHaveLength(2);
	app.unmount();

	const restored = visit(orders);
	const restoredNav = await screen.findByRole("navigation", {
		name: "Open tabs",
	});
	expect(
		within(restoredNav)
			.getByRole("link", { name: "public.orders tab" })
			.getAttribute("aria-current"),
	).toBe("page");
	fireEvent.click(
		within(restoredNav).getByRole("button", { name: "Close public.orders" }),
	);
	await waitFor(() =>
		expect(restored.router.state.location.pathname).toBe(accounts),
	);
	expect(
		within(restoredNav).queryByRole("link", { name: "public.orders tab" }),
	).toBeNull();
	fireEvent.click(
		within(restoredNav).getByRole("button", { name: "Close public.accounts" }),
	);
	await waitFor(() =>
		expect(restored.router.state.location.pathname).toBe(workspace),
	);
	expect(screen.queryByRole("navigation", { name: "Open tabs" })).toBeNull();
});

test("opens a named command dialog, searches cached tables, and restores keyboard focus", async () => {
	setViewport();
	Object.defineProperty(Element.prototype, "scrollIntoView", {
		configurable: true,
		value: vi.fn(),
	});
	try {
		const { router } = visit(workspace);
		const trigger = await screen.findByRole("button", {
			name: "Command palette",
		});
		trigger.focus();
		fireEvent.keyDown(trigger, { key: "k", ctrlKey: true });
		const dialog = await screen.findByRole("dialog", {
			name: "Command palette",
		});
		const input = within(dialog).getByRole("combobox", {
			name: "Search commands and tables",
		});
		expect(document.activeElement).toBe(input);
		const announcement = within(dialog).getByRole("status");
		expect(announcement.textContent).toBe("");
		fireEvent.change(input, { target: { value: "does not exist" } });
		expect(announcement.textContent).toBe("No matching commands or tables.");
		fireEvent.keyDown(input, { key: "Escape" });
		await waitFor(() => expect(document.activeElement).toBe(trigger));

		fireEvent.click(trigger);
		const reopened = await screen.findByRole("combobox", {
			name: "Search commands and tables",
		});
		fireEvent.change(reopened, { target: { value: "orders" } });
		expect(screen.getByRole("option", { name: "public.orders" })).toBeDefined();
		fireEvent.keyDown(reopened, { key: "ArrowDown" });
		fireEvent.keyDown(reopened, { key: "Enter" });
		await waitFor(() => expect(router.state.location.pathname).toBe(orders));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(request).not.toHaveBeenCalled();
	} finally {
		Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	}
});

test("offers the explorer and status controls in a mobile drawer", async () => {
	setViewport(true);
	visit(orders);
	const trigger = await screen.findByRole("button", { name: "Open explorer" });
	expect(
		screen.queryByRole("separator", { name: "Resize explorer" }),
	).toBeNull();
	expect(screen.queryByRole("tree")).toBeNull();
	fireEvent.click(trigger);
	const drawer = await screen.findByRole("dialog", { name: "Explorer" });
	expect(within(drawer).getByRole("tree")).toBeDefined();
	expect(
		within(drawer)
			.getByRole("link", { name: "Connection overview" })
			.getAttribute("href"),
	).toBe(workspace);
	const status = within(drawer).getByRole("region", {
		name: "Workbench status",
	});
	fireEvent.click(
		within(status).getByRole("button", { name: "Switch to dark theme" }),
	);
	expect(localStorage.getItem("dbvision.theme")).toBe("dark");
	expect(document.documentElement.classList.contains("dark")).toBe(true);
	fireEvent.keyDown(drawer, { key: "Escape" });
	await waitFor(() => expect(document.activeElement).toBe(trigger));
});

test.each(["ctrlKey", "metaKey"] as const)(
	"reserves %s+K for CodeMirror or a handler that already consumed it",
	async (modifier) => {
		setViewport();
		Object.defineProperty(Element.prototype, "scrollIntoView", {
			configurable: true,
			value: vi.fn(),
		});
		visit(workspace);
		const trigger = await screen.findByRole("button", {
			name: "Command palette",
		});
		const editor = document.createElement("div");
		editor.className = "cm-editor";
		const input = document.createElement("textarea");
		editor.appendChild(input);
		document.body.appendChild(editor);
		try {
			input.focus();
			fireEvent.keyDown(input, { key: "k", [modifier]: true });
			expect(screen.queryByRole("dialog")).toBeNull();
			trigger.focus();
			trigger.addEventListener("keydown", (event) => event.preventDefault(), {
				once: true,
			});
			fireEvent.keyDown(trigger, { key: "k", [modifier]: true });
			expect(screen.queryByRole("dialog")).toBeNull();
			fireEvent.keyDown(trigger, { key: "k", [modifier]: true });
			expect(
				await screen.findByRole("dialog", { name: "Command palette" }),
			).toBeDefined();
		} finally {
			editor.remove();
			Reflect.deleteProperty(Element.prototype, "scrollIntoView");
		}
	},
);

test("labels mobile actions and keeps settings reachable from the account menu", async () => {
	setViewport(true);
	visit("/");
	const nav = await screen.findByRole("navigation", { name: "Workbench" });
	expect(within(nav).getByRole("button", { name: "Diagram" }).textContent).toBe(
		"Diagram",
	);
	const account = within(nav).getByRole("button", { name: "Account" });
	expect(account.textContent).toBe("Account");
	fireEvent.keyDown(account, { key: "Enter" });
	const menu = await screen.findByRole("menu");
	expect(
		within(menu)
			.getByRole("menuitem", { name: "MCP clients" })
			.getAttribute("href"),
	).toBe("/settings/mcp-clients");
	expect(
		within(menu)
			.getByRole("menuitem", { name: "AI settings" })
			.getAttribute("href"),
	).toBe("/settings/ai");
});

test("lists the tables in the command palette on a phone, before the explorer ever opened", async () => {
	setViewport(true);
	Object.defineProperty(Element.prototype, "scrollIntoView", {
		configurable: true,
		value: vi.fn(),
	});
	try {
		const { queryClient } = visit(`${workspace}/sql`);
		queryClient.removeQueries({
			queryKey: structureQuery(userId, connectionId).queryKey,
		});
		const catalog = {
			schemas: [
				{
					name: "public",
					tables: [{ name: "orders", kind: "base table", estimatedRows: null }],
				},
			],
		};
		request.mockImplementation(async (url: string) =>
			Response.json(url.endsWith("/structure") ? catalog : {}),
		);
		await screen.findByRole("button", { name: "Open explorer" });
		expect(screen.queryByRole("tree")).toBeNull();
		fireEvent.keyDown(document, { key: "k", ctrlKey: true });
		const dialog = await screen.findByRole("dialog", {
			name: "Command palette",
		});

		expect(
			await within(dialog).findByRole("option", { name: "public.orders" }),
		).toBeDefined();
		expect(within(dialog).getByText("Tables")).toBeDefined();
	} finally {
		Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	}
});

test("gives every icon-only activity entry a tooltip, with MCP clients and AI settings told apart", async () => {
	setViewport();
	visit(workspace);
	const nav = await screen.findByRole("navigation", { name: "Workbench" });
	const entries = within(nav)
		.getAllByRole("link")
		.concat(within(nav).getAllByRole("button"));
	expect(entries.length).toBeGreaterThanOrEqual(7);
	for (const entry of entries) {
		const name = entry.getAttribute("aria-label");
		expect(name).toBeTruthy();
		expect(entry.textContent).toBe("");
		fireEvent.focus(entry);
		expect(
			await screen.findByRole("tooltip", { name: name ?? "" }),
		).toBeDefined();
		fireEvent.blur(entry);
	}
	const mcp = within(nav).getByRole("link", { name: "MCP clients" });
	const ai = within(nav).getByRole("link", { name: "AI settings" });
	expect(mcp.querySelector("svg")?.getAttribute("class")).not.toBe(
		ai.querySelector("svg")?.getAttribute("class"),
	);
});

test("reaches the account and appearance page from the account menu and the palette", async () => {
	setViewport();
	Object.defineProperty(Element.prototype, "scrollIntoView", {
		configurable: true,
		value: vi.fn(),
	});
	try {
		const { router } = visit("/");
		const nav = await screen.findByRole("navigation", { name: "Workbench" });
		fireEvent.keyDown(within(nav).getByRole("button", { name: "Account" }), {
			key: "Enter",
		});
		const menu = await screen.findByRole("menu");
		expect(
			within(menu)
				.getByRole("menuitem", { name: "Account and appearance" })
				.getAttribute("href"),
		).toBe("/settings/account");
		fireEvent.keyDown(menu, { key: "Escape" });

		fireEvent.keyDown(document, { key: "k", ctrlKey: true });
		fireEvent.click(
			await screen.findByRole("option", { name: "Account and appearance" }),
		);
		await waitFor(() =>
			expect(router.state.location.pathname).toBe("/settings/account"),
		);
	} finally {
		Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	}
});

test("uses a fixed explorer when the platform cannot measure the panels", async () => {
	visit(workspace);
	expect(await screen.findByRole("tree")).toBeDefined();
	expect(
		screen.queryByRole("separator", { name: "Resize explorer" }),
	).toBeNull();
	fireEvent.keyDown(document, { key: "b", metaKey: true });
	expect(screen.queryByRole("tree")).toBeNull();
	fireEvent.keyDown(document, { key: "b", metaKey: true });
	expect(screen.getByRole("tree")).toBeDefined();
});

test("reads a saved explorer width for the resizable desktop group", async () => {
	setViewport();
	localStorage.setItem(
		"react-resizable-panels:dbvision.layout.shell:explorer:work-area",
		JSON.stringify({ explorer: 30, "work-area": 70 }),
	);
	visit(workspace);
	const handle = await screen.findByRole("separator", {
		name: "Resize explorer",
	});
	expect(handle.getAttribute("aria-orientation")).toBe("vertical");
	expect(handle.tabIndex).toBe(0);
	expect(
		Number(document.getElementById("explorer")?.style.flexGrow),
	).toBeCloseTo(0.3);
});

test("leaves the edit form as the only main landmark on its route", async () => {
	visit(`${workspace}/edit`);
	await screen.findByRole("heading", { name: "Edit connection" });
	expect(screen.getAllByRole("main")).toHaveLength(1);
	expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
});

test("shows which connection is open and what the AI sees, and lets the user switch", async () => {
	const { queryClient, router } = visit(workspace);
	const archive = { ...reportingConnection, id: "archive", name: "Archive" };
	queryClient.setQueryData(connectionsQuery(userId).queryKey, [
		reportingConnection,
		archive,
	]);
	queryClient.setQueryData(
		connectionQuery(userId, archive.id).queryKey,
		archive,
	);
	queryClient.setQueryData(structureQuery(userId, archive.id).queryKey, {
		schemas: [],
	});
	const status = await screen.findByRole("region", {
		name: "Workbench status",
	});
	expect(within(status).getByText("Reporting")).toBeDefined();
	expect(
		within(status).getByText("PostgreSQL at db.example:5432/shop"),
	).toBeDefined();
	expect(within(status).getByText("AI sees: sample rows")).toBeDefined();
	const explorer = screen.getByRole("complementary", { name: "Explorer" });
	const switcher = within(explorer).getByRole("button", {
		name: "Reporting, switch connection",
	});
	fireEvent.keyDown(switcher, { key: "Enter" });
	fireEvent.click(await screen.findByRole("menuitem", { name: "Archive" }));
	await waitFor(() =>
		expect(router.state.location.pathname).toBe("/connections/archive"),
	);
	expect(await within(status).findByText("Archive")).toBeDefined();
	const switchers = within(explorer).getAllByRole("button", {
		name: /switch connection/,
	});
	expect(switchers.map((button) => button.getAttribute("aria-label"))).toEqual([
		"Archive, switch connection",
	]);
});

test("shows no connection identity on pages that have no connection", async () => {
	visit("/");
	const status = await screen.findByRole("region", {
		name: "Workbench status",
	});
	expect(within(status).queryByText("AI sees: sample rows")).toBeNull();
	expect(
		screen.queryByRole("button", { name: /switch connection/ }),
	).toBeNull();
});
