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
import { createAppRouter } from "../../router.tsx";
import { ConsentPage } from "./ConsentPage.tsx";
import { useConsent } from "./consent.ts";

// The auth client keeps the fetch it finds when it is created, so the fake goes in first.
const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});

const reports = { id: "reports", name: "Reports" };
const archive = { id: "archive", name: "Archive" };

function signedQuery() {
	const params = new URLSearchParams({
		client_id: "https://client.example/metadata.json",
		redirect_uri: "http://127.0.0.1:3838/callback",
		scope: "openid",
	});
	for (const name of [...params.keys(), "ba_param"]) {
		params.append("ba_param", name);
	}
	params.set("sig", "signed-request");
	return params.toString();
}

function serve({
	connections = [reports, archive],
	access = Response.json({ url: "#decided" }),
}: {
	connections?: object[];
	access?: Response | Promise<Response>;
} = {}) {
	fetchMock.mockImplementation(async (input: string) => {
		const { pathname } = new URL(input, window.location.origin);
		switch (pathname) {
			case "/api/auth/oauth2/public-client":
				return Response.json({ client_name: "Database assistant" });
			case "/api/connections":
				return Response.json(connections);
			case "/api/mcp/access":
				return access;
			case "/api/auth/oauth2/consent":
				return Response.json({ redirect: true, url: "#decided" });
			default:
				return new Response(null, { status: 404 });
		}
	});
}

function Consent() {
	return <ConsentPage {...useConsent(window.location.search, "ada")} />;
}

function renderConsent(search = signedQuery()) {
	window.history.replaceState(null, "", `/consent?${search}`);
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const router = createAppRouter(queryClient, createMemoryHistory());
	render(<Consent />, {
		wrapper: ({ children }) => (
			<QueryClientProvider client={queryClient}>
				<RouterContextProvider router={router}>
					{children}
				</RouterContextProvider>
			</QueryClientProvider>
		),
	});
	return queryClient;
}

function requestsTo(path: string) {
	return fetchMock.mock.calls.filter(
		([url]) => new URL(url, window.location.origin).pathname === path,
	);
}

function bodyOf(call: unknown[]) {
	return JSON.parse((call[1] as { body: string }).body);
}

const accept = () =>
	screen.getByRole<HTMLButtonElement>("button", { name: "Accept" });
const checkbox = (name: string) =>
	screen.findByRole<HTMLInputElement>("checkbox", { name });

afterEach(() => {
	cleanup();
	window.history.replaceState(null, "", "/");
	fetchMock.mockReset();
});

describe("choosing the connections an MCP client may use", () => {
	it("offers every connection unchecked and keeps Accept off until one is checked", async () => {
		serve();
		renderConsent();

		const group = await screen.findByRole("group", {
			name: "Connections this client may use",
		});
		const boxes = within(group).getAllByRole<HTMLInputElement>("checkbox");
		expect(boxes.map((box) => box.checked)).toEqual([false, false]);
		expect(accept().disabled).toBe(true);
		expect(group.getAttribute("aria-describedby")).toBeTruthy();
		expect(
			document.getElementById(group.getAttribute("aria-describedby") ?? "")
				?.textContent,
		).toBe("Select at least one connection to accept.");
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name: "Deny" }).disabled,
		).toBe(false);
	});

	it("enables Accept once a connection is checked and clears the error", async () => {
		serve();
		renderConsent();

		fireEvent.click(await checkbox("Reports"));

		expect(accept().disabled).toBe(false);
		expect(
			screen.queryByText("Select at least one connection to accept."),
		).toBeNull();
		fireEvent.click(await checkbox("Reports"));
		expect(accept().disabled).toBe(true);
	});

	it("submits the signed request and only the checked connections together", async () => {
		serve();
		const search = signedQuery();
		renderConsent(`${search}&utm_source=unsigned`);

		fireEvent.click(await checkbox("Archive"));
		fireEvent.click(accept());

		await waitFor(() => expect(window.location.hash).toBe("#decided"));
		expect(requestsTo("/api/mcp/access")).toHaveLength(1);
		expect(bodyOf(requestsTo("/api/mcp/access")[0] ?? [])).toEqual({
			oauthQuery: search,
			connectionIds: ["archive"],
		});
		expect(requestsTo("/api/auth/oauth2/consent")).toHaveLength(0);
	});

	it("shows an error and stays on the page when authorization fails", async () => {
		serve({ access: Response.json({ error: "nope" }, { status: 500 }) });
		renderConsent();

		fireEvent.click(await checkbox("Reports"));
		fireEvent.click(accept());

		expect((await screen.findByRole("alert")).textContent).toContain(
			"Could not save the connections. Nothing was authorized.",
		);
		expect(requestsTo("/api/auth/oauth2/consent")).toHaveLength(0);
		expect(accept().disabled).toBe(false);
	});

	it("submits the same signed request once even if the URL changes while awaiting consent", async () => {
		const access = Promise.withResolvers<Response>();
		serve({ access: access.promise });
		const search = signedQuery();
		renderConsent(search);

		fireEvent.click(await checkbox("Reports"));
		fireEvent.click(accept());
		await waitFor(() => expect(requestsTo("/api/mcp/access")).toHaveLength(1));
		const next = new URLSearchParams(search);
		next.set("sig", "different-request");
		window.history.replaceState(null, "", `/consent?${next}`);
		access.resolve(Response.json({ url: "#decided" }));

		await waitFor(() => expect(window.location.hash).toBe("#decided"));
		expect(requestsTo("/api/mcp/access")).toHaveLength(1);
		expect(bodyOf(requestsTo("/api/mcp/access")[0] ?? [])).toEqual({
			oauthQuery: search,
			connectionIds: ["reports"],
		});
		expect(requestsTo("/api/auth/oauth2/consent")).toHaveLength(0);
	});

	it("writes no grant when the user denies", async () => {
		serve();
		renderConsent();

		fireEvent.click(await screen.findByRole("button", { name: "Deny" }));

		await waitFor(() => expect(window.location.hash).toBe("#decided"));
		expect(requestsTo("/api/mcp/access")).toHaveLength(0);
		expect(
			bodyOf(requestsTo("/api/auth/oauth2/consent")[0] ?? []),
		).toMatchObject({
			accept: false,
		});
	});

	it("writes no grant when a checked connection is denied afterwards", async () => {
		serve();
		renderConsent();

		fireEvent.click(await checkbox("Reports"));
		fireEvent.click(screen.getByRole("button", { name: "Deny" }));

		await waitFor(() => expect(window.location.hash).toBe("#decided"));
		expect(requestsTo("/api/mcp/access")).toHaveLength(0);
	});

	it("shows connection names as text", async () => {
		serve({ connections: [{ id: "x", name: "<b>Reports</b>" }] });
		renderConsent();

		expect(await checkbox("<b>Reports</b>")).toBeDefined();
		expect(document.querySelector("b")).toBeNull();
	});

	it("explains that a client needs a connection and links to creating one", async () => {
		serve({ connections: [] });
		renderConsent();

		expect(
			await screen.findByText(/You have no saved connections/),
		).toBeDefined();
		const link = screen.getByRole("link", { name: "Create a connection" });
		expect(link.getAttribute("href")).toBe("/connections/new");
		expect(screen.queryByRole("group")).toBeNull();
		expect(accept().disabled).toBe(true);
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name: "Deny" }).disabled,
		).toBe(false);
	});

	it("disables Accept when the last checked connection disappears", async () => {
		serve({ connections: [reports] });
		const queryClient = renderConsent();
		fireEvent.click(await checkbox("Reports"));
		expect(accept().disabled).toBe(false);

		serve({ connections: [] });
		await queryClient.invalidateQueries();

		expect(
			await screen.findByText(/You have no saved connections/),
		).toBeDefined();
		expect(accept().disabled).toBe(true);
	});

	it("renders the AI data mode badge next to each connection without changing its label", async () => {
		serve({
			connections: [
				{ id: "reports", name: "Reports", aiDataMode: "schema" },
				{ id: "archive", name: "Archive", aiDataMode: "samples" },
			],
		});
		renderConsent();

		expect(await checkbox("Reports")).toBeDefined();
		expect(screen.getByText("AI sees: schema only")).toBeDefined();
		expect(screen.getByText("AI sees: sample rows")).toBeDefined();
		expect(screen.getByText("Database assistant")).toBeDefined();
		expect(
			screen.getByText("Accepting or denying returns you to your MCP client."),
		).toBeDefined();
		expect(
			screen.getByText(
				"The client name is provided by the client and is not verified by DBVision.",
			),
		).toBeDefined();

		const group = screen.getByRole("group", {
			name: "Connections this client may use",
		});
		const hint = document.getElementById(
			group.getAttribute("aria-describedby") ?? "",
		);
		expect(hint?.className).not.toContain("text-destructive");
	});
});
