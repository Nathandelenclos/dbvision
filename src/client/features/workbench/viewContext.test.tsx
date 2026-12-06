import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
	useDiscardTab,
	useTabTitle,
	useViewStatus,
	WorkbenchViewContext,
} from "./viewContext.ts";

function TableView({ count }: { count: number }) {
	useTabTitle("Orders");
	useViewStatus(`${count} rows`);
	return null;
}

afterEach(cleanup);

test("publishes the title and status for the current route and clears its status on exit", () => {
	const href = "/connections/reporting/tables/public/orders";
	const setTitle = vi.fn();
	const setStatus = vi.fn();
	const discardTab = vi.fn();
	const { rerender, unmount } = render(
		<WorkbenchViewContext value={{ href, setTitle, setStatus, discardTab }}>
			<TableView count={12} />
		</WorkbenchViewContext>,
	);
	expect(setTitle).toHaveBeenLastCalledWith({ href, text: "Orders" });
	expect(setStatus).toHaveBeenLastCalledWith({ href, text: "12 rows" });
	rerender(
		<WorkbenchViewContext value={{ href, setTitle, setStatus, discardTab }}>
			<TableView count={24} />
		</WorkbenchViewContext>,
	);
	expect(setStatus).toHaveBeenLastCalledWith({ href, text: "24 rows" });
	unmount();
	expect(setStatus).toHaveBeenLastCalledWith({ href });
});

function Discarder() {
	const discardTab = useDiscardTab();
	return (
		<button type="button" onClick={() => discardTab("chat:first")}>
			Discard
		</button>
	);
}

test("hands a tab id to the workbench, and does nothing outside it", () => {
	const discardTab = vi.fn();
	const { unmount } = render(
		<WorkbenchViewContext
			value={{
				href: "/",
				setTitle: vi.fn(),
				setStatus: vi.fn(),
				discardTab,
			}}
		>
			<Discarder />
		</WorkbenchViewContext>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(discardTab).toHaveBeenCalledExactlyOnceWith("chat:first");
	unmount();

	render(<Discarder />);
	expect(() =>
		fireEvent.click(screen.getByRole("button", { name: "Discard" })),
	).not.toThrow();
});
