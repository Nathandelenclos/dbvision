import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignUpForm } from "./SignUpForm.tsx";

afterEach(cleanup);

function fillIn(label: string, value: string) {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function submit() {
	fireEvent.click(screen.getByRole("button", { name: "Create account" }));
}

describe("sign-up form", () => {
	it("creates the account the user described", async () => {
		const onSignUp = vi.fn().mockResolvedValue(undefined);
		render(<SignUpForm onSignUp={onSignUp} />);

		fillIn("Name", "Ada");
		fillIn("Email", "ada@example.com");
		fillIn("Password", "correct horse");
		submit();

		await waitFor(() =>
			expect(onSignUp).toHaveBeenCalledWith({
				name: "Ada",
				email: "ada@example.com",
				password: "correct horse",
			}),
		);
	});

	it("asks for a longer password before creating the account", async () => {
		const onSignUp = vi.fn();
		render(<SignUpForm onSignUp={onSignUp} />);

		fillIn("Name", "Ada");
		fillIn("Email", "ada@example.com");
		fillIn("Password", "short");
		submit();

		expect(await screen.findByText("Use at least 8 characters.")).toBeDefined();
		expect(onSignUp).not.toHaveBeenCalled();
	});

	it("tells the user why the account was not created", async () => {
		const onSignUp = vi
			.fn()
			.mockResolvedValue("Sign-up is closed on this instance.");
		render(<SignUpForm onSignUp={onSignUp} />);

		fillIn("Name", "Ada");
		fillIn("Email", "ada@example.com");
		fillIn("Password", "correct horse");
		submit();

		expect((await screen.findByRole("alert")).textContent).toBe(
			"Sign-up is closed on this instance.",
		);
	});

	it("shows the password rule before submit and toggles password visibility", () => {
		render(<SignUpForm onSignUp={vi.fn()} />);

		const password = screen.getByLabelText<HTMLInputElement>("Password");
		const rule = screen.getByText("At least 8 characters.");
		expect(password.getAttribute("aria-describedby")).toContain(rule.id);
		expect(password.type).toBe("password");

		fireEvent.click(screen.getByRole("button", { name: "Show password" }));
		expect(password.type).toBe("text");
	});
});
