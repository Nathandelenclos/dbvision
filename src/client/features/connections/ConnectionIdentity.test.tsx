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
	within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppRouter } from "../../router.tsx";
import {
	ConnectionStatus,
	ConnectionSwitcher,
	connectionsQuery,
	type SavedConnection,
} from "./index.ts";

const reporting = {
	id: "reporting",
	name: "Reporting",
	engine: "postgres",
	aiDataMode: "samples",
	host: "db.example",
	port: 5432,
	database: "shop",
	file: null,
} as SavedConnection;
const archive = {
	id: "archive",
	name: "Archive",
	engine: "sqlite",
	aiDataMode: "schema",
	host: null,
	port: null,
	database: null,
	file: "archive.db",
} as SavedConnection;

function renderWith(
	node: ReactNode,
	connections: SavedConnection[] | null = [reporting, archive],
) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { staleTime: Infinity, retry: false } },
	});
	if (connections) {
		queryClient.setQueryData(connectionsQuery("ada").queryKey, connections);
	}
	const router = createAppRouter(queryClient, createMemoryHistory());
	return render(node, {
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

describe("connection status", () => {
	it("names the connection, where it points and what the AI sees", () => {
		renderWith(<ConnectionStatus userId="ada" connectionId="reporting" />);

		expect(screen.getByText("Reporting")).toBeDefined();
		expect(
			screen.getByText("PostgreSQL at db.example:5432/shop"),
		).toBeDefined();
		expect(screen.getByText("AI sees: sample rows")).toBeDefined();
	});

	it("describes a SQLite connection by its file", () => {
		renderWith(<ConnectionStatus userId="ada" connectionId="archive" />);

		expect(screen.getByText("SQLite file archive.db")).toBeDefined();
		expect(screen.getByText("AI sees: schema only")).toBeDefined();
	});

	it("shows nothing for a connection that is not in the list", () => {
		const { container } = renderWith(
			<ConnectionStatus userId="ada" connectionId="gone" />,
		);

		expect(container.textContent).toBe("");
	});

	it("keeps the place of the identity while the list loads", () => {
		vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
		const { container } = renderWith(
			<ConnectionStatus userId="ada" connectionId="reporting" />,
			null,
		);

		expect(container.querySelector("[data-slot=skeleton]")).not.toBeNull();
	});
});

describe("connection switcher", () => {
	it("shows the open connection and lists the others as links", async () => {
		renderWith(<ConnectionSwitcher userId="ada" connectionId="reporting" />);

		const trigger = screen.getByRole("button", {
			name: "Reporting, switch connection",
		});
		expect(trigger.textContent).toBe("Reporting");
		fireEvent.keyDown(trigger, { key: "Enter" });
		const menu = await screen.findByRole("menu");

		const current = within(menu).getByRole("menuitem", { name: "Reporting" });
		expect(current.getAttribute("aria-current")).toBe("true");
		expect(current.getAttribute("href")).toBe("/connections/reporting");
		const other = within(menu).getByRole("menuitem", { name: "Archive" });
		expect(other.getAttribute("aria-current")).toBeNull();
		expect(other.getAttribute("href")).toBe("/connections/archive");
		expect(
			within(menu)
				.getByRole("menuitem", { name: "All connections" })
				.getAttribute("href"),
		).toBe("/connections");
		expect(
			within(menu)
				.getByRole("menuitem", { name: "New connection" })
				.getAttribute("href"),
		).toBe("/connections/new");
	});

	it("still offers the list when the open connection is unknown", () => {
		renderWith(<ConnectionSwitcher userId="ada" connectionId="gone" />);

		expect(
			screen.getByRole("button", { name: "Switch connection" }),
		).toBeDefined();
	});
});
