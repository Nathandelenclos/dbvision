import { cleanup, render, screen } from "@testing-library/react";
import { InboxIcon } from "lucide-react";
import { afterEach, expect, it } from "vitest";
import { EmptyState } from "./empty-state.tsx";

afterEach(cleanup);

it("shows the title, the help line and the action, and hides the icon from assistive technology", () => {
	const { container } = render(
		<EmptyState
			icon={InboxIcon}
			title="Nothing here"
			description="Add something to get started."
			action={<button type="button">Add</button>}
		/>,
	);

	expect(screen.getByText("Nothing here")).toBeDefined();
	expect(screen.getByText("Add something to get started.")).toBeDefined();
	expect(screen.getByRole("button", { name: "Add" })).toBeDefined();
	expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
		"true",
	);
});

it("renders the title alone when there is no help or action", () => {
	const { container } = render(<EmptyState icon={InboxIcon} title="Empty" />);

	expect(screen.getByText("Empty")).toBeDefined();
	expect(container.querySelectorAll("p")).toHaveLength(1);
	expect(screen.queryByRole("button")).toBeNull();
});
