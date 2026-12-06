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
import { tabStorageKey } from "../../lib/workbench-storage.ts";
import { createAppRouter } from "../../router.tsx";
import { ConnectionsPage } from "./index.ts";

const postgres = {
	id: "postgres-id",
	name: "Reporting",
	engine: "postgres",
	aiDataMode: "schema",
	host: "reports.example.com",
	port: 5432,
	database: "shop",
	file: null,
};
const sqlite = {
	id: "sqlite-id",
	name: "Archive",
	engine: "sqlite",
	aiDataMode: "results",
	host: null,
	file: "/data/archive.sqlite",
};

function renderConnections() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Infinity, retry: false } },
	});
	const router = createAppRouter(queryClient, createMemoryHistory());
	return render(<ConnectionsPage userId="ada" />, {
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
	localStorage.clear();
	vi.unstubAllGlobals();
});

async function openActions(name: string) {
	const trigger = await screen.findByRole("button", {
		name: `Actions for ${name}`,
	});
	fireEvent.keyDown(trigger, { key: "Enter" });
	return { trigger, menu: await screen.findByRole("menu") };
}

async function askToDelete(name: string) {
	const { trigger, menu } = await openActions(name);
	fireEvent.click(within(menu).getByRole("menuitem", { name: "Delete…" }));
	return {
		trigger,
		dialog: await screen.findByRole("alertdialog", { name: `Delete ${name}?` }),
	};
}

describe("connections", () => {
	it("shows each connection with its engine, target and what the AI sees", async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json([postgres, sqlite]));
		vi.stubGlobal("fetch", fetch);
		renderConnections();

		expect(await screen.findByText("Reporting")).toBeDefined();
		expect(
			screen.getByRole("link", { name: "Reporting" }).getAttribute("href"),
		).toBe("/connections/postgres-id");
		for (const text of [
			"PostgreSQL",
			"reports.example.com:5432/shop",
			"AI sees: schema only",
			"Archive",
			"SQLite",
			"/data/archive.sqlite",
			"AI sees: query results",
		]) {
			expect(screen.getByText(text)).toBeDefined();
		}
		expect(fetch).toHaveBeenCalledWith(
			"/api/connections",
			expect.objectContaining({ method: "GET" }),
		);
	});

	it("keeps Edit and Delete in a row menu with Edit as a router link", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(Response.json([postgres])),
		);
		renderConnections();
		expect(screen.queryByRole("menuitem")).toBeNull();

		const { menu } = await openActions("Reporting");

		expect(
			within(menu).getByRole("menuitem", { name: "Edit" }).getAttribute("href"),
		).toBe("/connections/postgres-id/edit");
		expect(
			within(menu).getByRole("menuitem", { name: "Delete…" }),
		).toBeDefined();
	});

	it("shows the empty state with its action and no second New connection link", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([])));
		renderConnections();

		expect(await screen.findByText("No connections yet.")).toBeDefined();
		const links = screen.getAllByRole("link", { name: "New connection" });
		expect(links).toHaveLength(1);
		expect(links[0]?.getAttribute("href")).toBe("/connections/new");
	});

	it("offers New connection in the header once there is a list", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(Response.json([postgres])),
		);
		renderConnections();

		await screen.findByText("Reporting");
		expect(
			screen.getByRole("link", { name: "New connection" }).getAttribute("href"),
		).toBe("/connections/new");
	});

	it("does not show the previous account's connections after switching accounts", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json([postgres]))
			.mockResolvedValueOnce(Response.json([]));
		vi.stubGlobal("fetch", fetch);
		const { rerender } = renderConnections();
		expect(await screen.findByText("Reporting")).toBeDefined();

		rerender(<ConnectionsPage userId="grace" />);

		expect(screen.queryByText("Reporting")).toBeNull();
		expect(await screen.findByText("No connections yet.")).toBeDefined();
	});

	it("asks for confirmation by name, then deletes, refreshes, forgets the tabs and says so", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json([postgres, sqlite]))
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(Response.json([sqlite]));
		vi.stubGlobal("fetch", fetch);
		localStorage.setItem(tabStorageKey("ada", "postgres-id"), "[]");
		localStorage.setItem(tabStorageKey("ada", "sqlite-id"), "[]");
		renderConnections();

		const { trigger, dialog } = await askToDelete("Reporting");
		expect(document.activeElement).toBe(
			within(dialog).getByRole("button", { name: "Cancel" }),
		);
		expect(fetch).toHaveBeenCalledTimes(1);
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		expect(screen.queryByRole("alertdialog")).toBeNull();
		await waitFor(() => expect(document.activeElement).toBe(trigger));
		expect(fetch).toHaveBeenCalledTimes(1);

		const second = await askToDelete("Reporting");
		fireEvent.click(
			within(second.dialog).getByRole("button", { name: "Delete connection" }),
		);

		await waitFor(() => expect(screen.queryByText("Reporting")).toBeNull());
		expect(screen.getByText("Archive")).toBeDefined();
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("heading", { name: "Connections" }),
			),
		);
		expect(await screen.findByText("Deleted Reporting")).toBeDefined();
		expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
			["/api/connections", "GET"],
			["/api/connections/postgres-id", "DELETE"],
			["/api/connections", "GET"],
		]);
		expect(
			localStorage.getItem(tabStorageKey("ada", "postgres-id")),
		).toBeNull();
		expect(
			localStorage.getItem(tabStorageKey("ada", "sqlite-id")),
		).not.toBeNull();
	});

	it("names the row it is about to delete and leaves the others alone", async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json([postgres, sqlite]));
		vi.stubGlobal("fetch", fetch);
		renderConnections();

		const { dialog } = await askToDelete("Archive");

		expect(
			within(dialog).getByRole("button", { name: "Cancel" }),
		).toBeDefined();
		expect(
			screen.queryByRole("alertdialog", { name: "Delete Reporting?" }),
		).toBeNull();
		fireEvent.keyDown(dialog, { key: "Escape" });
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("shows a list error instead of the empty state", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(new Response(null, { status: 500 })),
		);
		renderConnections();

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Could not load connections.",
		);
		expect(screen.queryByText("No connections yet.")).toBeNull();
	});

	it("keeps the connection and its tabs if deletion fails, and says so", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json([postgres]))
			.mockResolvedValueOnce(new Response(null, { status: 500 }));
		vi.stubGlobal("fetch", fetch);
		localStorage.setItem(tabStorageKey("ada", "postgres-id"), "[]");
		renderConnections();

		const { dialog } = await askToDelete("Reporting");
		fireEvent.click(
			within(dialog).getByRole("button", { name: "Delete connection" }),
		);

		expect(
			await screen.findByText("Could not delete Reporting. Try again."),
		).toBeDefined();
		expect(screen.getByText("Reporting")).toBeDefined();
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(
			localStorage.getItem(tabStorageKey("ada", "postgres-id")),
		).not.toBeNull();
	});

	it("shows skeleton rows with a status while the list loads", async () => {
		vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
		renderConnections();

		const status = await screen.findByRole("status");
		expect(status.textContent).toBe("Loading connections…");
		expect(
			status.querySelectorAll("[data-slot=skeleton]").length,
		).toBeGreaterThan(0);
	});
});
