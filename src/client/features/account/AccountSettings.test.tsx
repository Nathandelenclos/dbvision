import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AccountSettings } from "./index.ts";

afterEach(() => {
	cleanup();
	localStorage.removeItem("dbvision.theme");
});

it("shows the account and restores the theme preference on a new mount", () => {
	const account = <AccountSettings email="ada@example.test" />;
	const { unmount } = render(account);

	expect(screen.getByText("ada@example.test")).toBeDefined();
	const theme = screen.getByLabelText<HTMLSelectElement>("Theme");
	expect(theme.value).toBe("system");
	fireEvent.change(theme, { target: { value: "dark" } });
	expect(localStorage.getItem("dbvision.theme")).toBe("dark");

	unmount();
	render(account);
	const restored = screen.getByLabelText<HTMLSelectElement>("Theme");
	expect(restored.value).toBe("dark");
	fireEvent.change(restored, { target: { value: "system" } });
	expect(localStorage.getItem("dbvision.theme")).toBe("system");
});
