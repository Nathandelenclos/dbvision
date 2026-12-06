import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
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
	const { rerender, unmount } = render(
		<WorkbenchViewContext value={{ href, setTitle, setStatus }}>
			<TableView count={12} />
		</WorkbenchViewContext>,
	);
	expect(setTitle).toHaveBeenLastCalledWith({ href, text: "Orders" });
	expect(setStatus).toHaveBeenLastCalledWith({ href, text: "12 rows" });
	rerender(
		<WorkbenchViewContext value={{ href, setTitle, setStatus }}>
			<TableView count={24} />
		</WorkbenchViewContext>,
	);
	expect(setStatus).toHaveBeenLastCalledWith({ href, text: "24 rows" });
	unmount();
	expect(setStatus).toHaveBeenLastCalledWith({ href });
});
