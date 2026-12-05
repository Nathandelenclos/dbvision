import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type Session,
	sessionQuery,
	signUpOpenQuery,
} from "./features/auth/index.ts";
import { App, createAppRouter } from "./router.tsx";

// The auth client keeps the fetch it finds when it is created, so the fake goes in first.
const fetchMock = vi.hoisted(() => {
	const mock = vi.fn();
	globalThis.fetch = mock;
	return mock;
});

afterEach(() => {
	cleanup();
	fetchMock.mockReset();
});

const ada = { user: { id: "ada", email: "ada@example.com" } } as Session;

/** Makes every request get this answer from the server. */
function serverAnswers(status: number, body: unknown = {}) {
	fetchMock.mockImplementation(
		async () =>
			new Response(JSON.stringify(body), {
				status,
				headers: { "Content-Type": "application/json" },
			}),
	);
}

/** Opens `path` with the server answers already known. `signUpOpen: null` leaves it to ask the server. */
function visit(
	path: string,
	{
		session = null as Session | null,
		signUpOpen = false as boolean | null,
	} = {},
) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { staleTime: Number.POSITIVE_INFINITY, retry: false },
		},
	});
	queryClient.setQueryData(sessionQuery.queryKey, session);
	if (signUpOpen !== null) {
		queryClient.setQueryData(signUpOpenQuery.queryKey, signUpOpen);
	}
	const router = createAppRouter(
		queryClient,
		createMemoryHistory({ initialEntries: [path] }),
	);
	render(<App queryClient={queryClient} router={router} />);
	return router;
}

describe("protected pages", () => {
	it.each([
		"/?tab=recent",
		"/connections",
		"/connections/reporting",
		"/connections/new",
		"/connections/sample/edit",
	])(
		"sends a visitor from %s to sign-in, remembering the path",
		async (path) => {
			const router = visit(path);

			expect(
				await screen.findByRole("heading", { name: "Sign in to DBVision" }),
			).toBeDefined();
			expect(router.state.location.pathname).toBe("/login");
			expect(router.state.location.search).toEqual({ redirect: path });
		},
	);

	it.each([
		["/connections/new", "New connection"],
		["/connections/sample/edit", "Edit connection"],
	])("opens %s with the form for a signed-in user", async (path, title) => {
		fetchMock.mockImplementation(async (url: string) => {
			if (url === "/api/engines") return Response.json(["sqlite"]);
			if (url === "/api/connections/sample") {
				return Response.json({
					id: "sample",
					name: "Archive",
					engine: "sqlite",
					file: "archive.db",
					hasPassword: false,
				});
			}
			return new Response(null, { status: 404 });
		});
		visit(path, { session: ada });

		expect(await screen.findByRole("heading", { name: title })).toBeDefined();
		const name = await screen.findByRole<HTMLInputElement>("textbox", {
			name: "Name *",
		});
		expect(name.value).toBe(title === "Edit connection" ? "Archive" : "");
	});

	it("open for a signed-in user", async () => {
		serverAnswers(200, []);
		visit("/", { session: ada });

		expect(
			await screen.findByRole("heading", { name: "DBVision" }),
		).toBeDefined();
		expect(screen.getByText("Signed in as ada@example.com")).toBeDefined();
		fireEvent.click(screen.getByRole("link", { name: "Connections" }));
		expect(await screen.findByText("No connections yet.")).toBeDefined();
	});

	it("opens the selected connection's workspace from the list", async () => {
		fetchMock
			.mockResolvedValueOnce(
				Response.json([
					{ id: "reporting", name: "Reporting", engine: "postgres" },
				]),
			)
			.mockResolvedValueOnce(
				Response.json({ schemas: [{ name: "public", tables: [] }] }),
			);
		const router = visit("/connections", { session: ada });

		fireEvent.click(await screen.findByRole("link", { name: "Reporting" }));

		expect(
			await screen.findByRole("heading", { name: "Connection workspace" }),
		).toBeDefined();
		expect(
			await screen.findByRole("treeitem", { name: "public" }),
		).toBeDefined();
		expect(router.state.location.pathname).toBe("/connections/reporting");
		expect(fetchMock).toHaveBeenLastCalledWith(
			"/api/connections/reporting/structure",
			expect.objectContaining({ method: "GET" }),
		);
	});
});

describe("sign-in page", () => {
	function signIn(email: string, password: string) {
		fireEvent.change(screen.getByLabelText("Email"), {
			target: { value: email },
		});
		fireEvent.change(screen.getByLabelText("Password"), {
			target: { value: password },
		});
		fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
	}

	it("takes a user with the right password to the page they asked for", async () => {
		fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			const body = url.includes("/sign-in/")
				? { redirect: false, token: "session-token", user: ada.user }
				: { session: { userId: "ada" }, user: ada.user };
			return Response.json(body);
		});
		const router = visit("/login?redirect=%2F%3Ftab%3Drecent");

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		signIn("ada@example.com", "correct horse");

		expect(
			await screen.findByText("Signed in as ada@example.com"),
		).toBeDefined();
		expect(router.state.location.pathname).toBe("/");
		expect(router.state.location.search).toEqual({ tab: "recent" });
	});

	it("tells the user their email or password is wrong and keeps them out", async () => {
		serverAnswers(401, {
			code: "INVALID_EMAIL_OR_PASSWORD",
			message: "Invalid email or password",
		});
		const router = visit("/login?redirect=%2F");

		await screen.findByRole("heading", { name: "Sign in to DBVision" });
		signIn("ada@example.com", "wrong horse");

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Wrong email or password.",
		);
		expect(router.state.location.pathname).toBe("/login");
		expect(screen.queryByText(/Signed in as/)).toBeNull();
	});
});

describe("sign-out", () => {
	it("tells the user when it failed and keeps them on the page", async () => {
		serverAnswers(500);
		const router = visit("/", { session: ada });

		fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Sign-out failed. Try again in a moment.",
		);
		expect(router.state.location.pathname).toBe("/");
	});
});

describe("sign-up page", () => {
	it("is offered from sign-in while sign-up is open", async () => {
		visit("/login", { signUpOpen: true });

		expect(
			await screen.findByRole("link", { name: "Create one" }),
		).toBeDefined();
	});

	it("lets a visitor create an account while sign-up is open", async () => {
		visit("/signup", { signUpOpen: true });

		expect(
			await screen.findByRole("heading", {
				name: "Create your DBVision account",
			}),
		).toBeDefined();
	});

	it("is hidden once sign-up is closed", async () => {
		const router = visit("/signup", { signUpOpen: false });

		expect(
			await screen.findByRole("heading", { name: "Sign in to DBVision" }),
		).toBeDefined();
		await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
		expect(screen.queryByRole("link", { name: "Create one" })).toBeNull();
	});

	it("leaves sign-in available when the server cannot say whether sign-up is open", async () => {
		fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
		const router = visit("/login", { signUpOpen: null });

		await waitFor(() =>
			expect(
				router.options.context.queryClient.getQueryState(
					signUpOpenQuery.queryKey,
				)?.status,
			).toBe("error"),
		);
		expect(screen.getByRole("button", { name: "Sign in" })).toBeDefined();
		expect(screen.queryByRole("link", { name: "Create one" })).toBeNull();
	});
});
