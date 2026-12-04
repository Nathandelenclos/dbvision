import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Session, sessionQuery, signUpOpenQuery } from "./auth/client.ts";
import { App, createAppRouter } from "./router.tsx";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const ada = { user: { email: "ada@example.com" } } as Session;

/** Opens `path` with the server answers already known, so no request leaves the test. */
function visit(
	path: string,
	{
		session = null as Session | null,
		signUpOpen = false as boolean | undefined,
	} = {},
) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { staleTime: Number.POSITIVE_INFINITY, retry: false },
		},
	});
	queryClient.setQueryData(sessionQuery.queryKey, session);
	if (signUpOpen !== undefined) {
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
	it("send a visitor to sign-in, remembering the page they asked for", async () => {
		const router = visit("/?tab=recent");

		expect(
			await screen.findByRole("heading", { name: "Sign in to DBVision" }),
		).toBeDefined();
		expect(router.state.location.pathname).toBe("/login");
		expect(router.state.location.search).toEqual({ redirect: "/?tab=recent" });
	});

	it("open for a signed-in user", async () => {
		visit("/", { session: ada });

		expect(
			await screen.findByRole("heading", { name: "DBVision" }),
		).toBeDefined();
		expect(screen.getByText("Signed in as ada@example.com")).toBeDefined();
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
		vi.stubGlobal(
			"fetch",
			vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
		);
		visit("/login", { signUpOpen: undefined });

		expect(
			await screen.findByRole("button", { name: "Sign in" }),
		).toBeDefined();
		expect(screen.queryByRole("link", { name: "Create one" })).toBeNull();
	});
});
