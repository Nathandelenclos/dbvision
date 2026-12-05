import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	RouterContextProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppRouter } from "../../router.tsx";
import { ConnectionsPage } from "./index.ts";

const postgres = {
	id: "postgres-id",
	name: "Reporting",
	engine: "postgres",
	aiDataMode: "schema",
	host: "reports.example.com",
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
				</RouterContextProvider>
			</QueryClientProvider>
		),
	});
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("connections", () => {
	it("shows saved connections and their host or file", async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json([postgres, sqlite]));
		vi.stubGlobal("fetch", fetch);
		renderConnections();

		expect(await screen.findByText("Reporting")).toBeDefined();
		expect(
			screen.getByRole("link", { name: "Reporting" }).getAttribute("href"),
		).toBe("/connections/postgres-id");
		expect(
			screen.getByRole("link", { name: "Edit Reporting" }).getAttribute("href"),
		).toBe("/connections/postgres-id/edit");
		for (const text of [
			"postgres",
			"reports.example.com",
			"AI sees: schema only",
			"Archive",
			"sqlite",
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

	it("shows the empty state and links to the new connection form", async () => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([])));
		renderConnections();

		expect(await screen.findByText("No connections yet.")).toBeDefined();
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

	it("requires confirmation and refreshes the list after deleting", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json([postgres]))
			.mockResolvedValueOnce(new Response(null, { status: 204 }))
			.mockResolvedValueOnce(Response.json([sqlite]));
		vi.stubGlobal("fetch", fetch);
		renderConnections();

		fireEvent.click(
			await screen.findByRole("button", { name: "Delete Reporting" }),
		);
		expect(fetch).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(
			screen.queryByRole("button", { name: "Confirm delete Reporting" }),
		).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole("button", { name: "Delete Reporting" }));
		fireEvent.click(
			screen.getByRole("button", { name: "Confirm delete Reporting" }),
		);

		expect(await screen.findByText("Archive")).toBeDefined();
		expect(screen.queryByText("Reporting")).toBeNull();
		expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
			["/api/connections", "GET"],
			["/api/connections/postgres-id", "DELETE"],
			["/api/connections", "GET"],
		]);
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

	it("keeps the connection visible if deletion fails", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json([postgres]))
			.mockResolvedValueOnce(new Response(null, { status: 500 }));
		vi.stubGlobal("fetch", fetch);
		renderConnections();

		fireEvent.click(
			await screen.findByRole("button", { name: "Delete Reporting" }),
		);
		fireEvent.click(
			screen.getByRole("button", { name: "Confirm delete Reporting" }),
		);

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Could not delete the connection.",
		);
		expect(screen.getByText("Reporting")).toBeDefined();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("shows a loading state while the list loads", async () => {
		vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
		renderConnections();

		expect((await screen.findByRole("status")).textContent).toBe(
			"Loading connections…",
		);
	});

	it("arms the confirmation of one row at a time and announces it", async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json([postgres, sqlite]));
		vi.stubGlobal("fetch", fetch);
		renderConnections();

		fireEvent.click(
			await screen.findByRole("button", { name: "Delete Reporting" }),
		);
		expect(screen.getByText("Confirm to delete Reporting.")).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Delete Archive" }));

		expect(
			screen.getByRole("button", { name: "Delete Reporting" }),
		).toBeDefined();
		expect(
			screen.getByRole("button", { name: "Confirm delete Archive" }),
		).toBeDefined();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("disarms the confirmation when focus leaves the row", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(Response.json([postgres])),
		);
		renderConnections();
		const remove = await screen.findByRole("button", {
			name: "Delete Reporting",
		});
		remove.focus();
		fireEvent.click(remove);
		const confirm = screen.getByRole("button", {
			name: "Confirm delete Reporting",
		});

		fireEvent.blur(confirm, { relatedTarget: document.body });

		expect(
			screen.getByRole("button", { name: "Delete Reporting" }),
		).toBeDefined();
	});
});
