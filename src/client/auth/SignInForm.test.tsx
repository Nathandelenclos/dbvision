import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "./SignInForm.tsx";

afterEach(cleanup);

function fillIn(label: string, value: string) {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function submit() {
	fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("sign-in form", () => {
	it("signs in with the email and password the user entered", async () => {
		const onSignIn = vi.fn().mockResolvedValue(undefined);
		render(<SignInForm onSignIn={onSignIn} />);

		fillIn("Email", "ada@example.com");
		fillIn("Password", "correct horse");
		submit();

		await waitFor(() =>
			expect(onSignIn).toHaveBeenCalledWith({
				email: "ada@example.com",
				password: "correct horse",
			}),
		);
	});

	it("tells the user why sign-in failed", async () => {
		const onSignIn = vi.fn().mockResolvedValue("Wrong email or password.");
		render(<SignInForm onSignIn={onSignIn} />);

		fillIn("Email", "ada@example.com");
		fillIn("Password", "wrong");
		submit();

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Wrong email or password.",
		);
	});

	it("tells the user when the server cannot be reached", async () => {
		const onSignIn = vi
			.fn()
			.mockRejectedValue(new TypeError("Failed to fetch"));
		render(<SignInForm onSignIn={onSignIn} />);

		fillIn("Email", "ada@example.com");
		fillIn("Password", "correct horse");
		submit();

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Something went wrong. Check your connection and try again.",
		);
	});

	it("asks for a valid email before trying to sign in", async () => {
		const onSignIn = vi.fn();
		render(<SignInForm onSignIn={onSignIn} />);

		fillIn("Email", "ada");
		fillIn("Password", "correct horse");
		submit();

		expect(
			await screen.findByText(
				"Enter an email address such as ada@example.com.",
			),
		).toBeDefined();
		expect(onSignIn).not.toHaveBeenCalled();
	});
});
