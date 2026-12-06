import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatDateTime, formatNumber } from "../../lib/format.ts";
import { ResultGrid } from "./index.ts";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("distinguishes NULL, empty text, and binary and shows values as plain text", () => {
	const markup = "<img src=x onerror=alert(1)>";
	const longText = markup.repeat(20);
	render(
		<ResultGrid
			columns={[
				{ name: "Missing", kind: "text" },
				{ name: "Empty", kind: "text" },
				{ name: "Payload", kind: "binary" },
				{ name: "Document", kind: "json" },
				{ name: "Created", kind: "datetime" },
				{ name: "Note", kind: "text" },
			]}
			rows={[[null, "", "AAH/", { markup }, "2026-12-05T12:00:00Z", longText]]}
		/>,
	);
	const grid = screen.getByRole("grid", { name: "Results" });
	const cells = within(grid).getAllByRole("cell");
	expect(cells[0]?.textContent).toBe("NULL");
	expect(cells[1]?.textContent).toBe("");
	expect(cells[2]?.textContent).toBe("Binary, 3 bytes");
	expect(cells[3]?.textContent).toBe(JSON.stringify({ markup }));
	expect(cells[4]?.textContent).toBe(formatDateTime("2026-12-05T12:00:00Z"));
	expect(cells[4]?.querySelector("time")?.dateTime).toBe(
		"2026-12-05T12:00:00Z",
	);
	expect(cells[5]?.textContent).toMatch(/…$/);
	expect(grid.querySelector("img")).toBeNull();

	fireEvent.click(screen.getByRole("button", { name: "Binary, 3 bytes" }));
	expect(screen.getByText("00 01 ff")).toBeDefined();
	fireEvent.keyDown(grid, { key: "ArrowRight" });
	expect(grid.getAttribute("aria-activedescendant")).toBe(cells[3]?.id);
	expect(
		screen.getByText(JSON.stringify({ markup }, null, 2), {
			exact: true,
			normalizer: (value) => value,
		}),
	).toBeDefined();
	fireEvent.keyDown(grid, { key: "ArrowRight" });
	fireEvent.keyDown(grid, { key: "ArrowRight" });
	expect(screen.getByText(longText)).toBeDefined();
});

it("fills a bounded pane only on request and formats numeric cells", () => {
	const options = {
		columns: [{ name: "Total", kind: "number" as const, type: "double" }],
		rows: [[141444.86]],
	};
	const view = render(<ResultGrid {...options} />);
	const viewport = screen.getByRole("grid").parentElement;
	expect(viewport?.classList.contains("max-h-96")).toBe(true);
	view.rerender(<ResultGrid {...options} fill />);
	expect(viewport?.classList.contains("max-h-96")).toBe(false);
	expect(viewport?.classList.contains("flex-1")).toBe(true);
	expect(
		screen.getByRole("cell", { name: formatNumber(141444.86) }),
	).toBeDefined();
	expect(
		screen
			.getByRole("columnheader", { name: "Total" })
			.getAttribute("aria-description"),
	).toBe("double");
});

it("renders a row window and requests more rows near the end", () => {
	const onEndReached = vi.fn();
	const columns = [{ name: "Name", kind: "text" }] as const;
	const rows = Array.from({ length: 100 }, (_, index) => [`Row ${index + 1}`]);
	const view = render(
		<ResultGrid columns={columns} rows={rows} onEndReached={onEndReached} />,
	);
	const grid = screen.getByRole("grid");
	expect(grid.getAttribute("aria-rowcount")).toBe("101");
	expect(screen.getByRole("cell", { name: "Row 1" })).toBeDefined();
	expect(screen.queryByRole("cell", { name: "Row 100" })).toBeNull();
	expect(onEndReached).not.toHaveBeenCalled();

	const viewport = grid.parentElement;
	if (!viewport) throw new Error("Missing scroll viewport");
	fireEvent.scroll(viewport, { target: { scrollTop: 3072 } });
	expect(screen.queryByRole("cell", { name: "Row 1" })).toBeNull();
	expect(screen.getByRole("cell", { name: "Row 100" })).toBeDefined();
	expect(onEndReached).toHaveBeenCalledOnce();
	view.rerender(
		<ResultGrid
			columns={columns}
			rows={rows}
			onEndReached={() => onEndReached()}
		/>,
	);
	expect(onEndReached).toHaveBeenCalledOnce();
});

it("keeps the active cell in view when arrowing past the initial row window", () => {
	const rows = Array.from({ length: 30 }, (_, index) => [`Row ${index + 1}`]);
	render(<ResultGrid columns={[{ name: "Name", kind: "text" }]} rows={rows} />);
	const grid = screen.getByRole("grid");
	const viewport = grid.parentElement;
	if (!viewport) throw new Error("Missing scroll viewport");
	Object.defineProperties(viewport, {
		scrollHeight: { value: 992 },
		scrollTo: {
			value: ({ top }: ScrollToOptions) =>
				fireEvent.scroll(viewport, { target: { scrollTop: top } }),
		},
	});
	grid.focus();
	for (let index = 0; index < 12; index++)
		fireEvent.keyDown(grid, { key: "ArrowDown" });

	expect(grid.getAttribute("aria-activedescendant")).toBe(
		screen.getByRole("cell", { name: "Row 13" }).id,
	);
	expect(screen.queryByRole("cell", { name: "Row 1" })).toBeNull();
});

it("emits the sort cycle and announces the controlled sort direction", () => {
	const columns = [{ name: "Name", kind: "text" }] as const;
	const onSortChange = vi.fn();
	const props = { columns, rows: [["One"]], onSortChange };
	const view = render(<ResultGrid {...props} />);
	const sortButton = screen.getByRole("button", { name: "Sort by Name" });
	fireEvent.click(sortButton);
	expect(onSortChange).toHaveBeenLastCalledWith({
		column: "Name",
		direction: "asc",
	});

	view.rerender(
		<ResultGrid {...props} sort={{ column: "Name", direction: "asc" }} />,
	);
	expect(screen.getByRole("columnheader").getAttribute("aria-sort")).toBe(
		"ascending",
	);
	fireEvent.click(sortButton);
	expect(onSortChange).toHaveBeenLastCalledWith({
		column: "Name",
		direction: "desc",
	});

	view.rerender(
		<ResultGrid {...props} sort={{ column: "Name", direction: "desc" }} />,
	);
	expect(screen.getByRole("columnheader").getAttribute("aria-sort")).toBe(
		"descending",
	);
	fireEvent.click(sortButton);
	expect(onSortChange).toHaveBeenLastCalledWith(undefined);
});

it("keeps bigint and decimal values exact and announces the selection in a live region", () => {
	const { container } = render(
		<ResultGrid
			columns={[
				{ name: "Id", kind: "bigint" },
				{ name: "Price", kind: "decimal" },
				{ name: "Active", kind: "boolean" },
			]}
			rows={[["9007199254740993", "0.10", false]]}
		/>,
	);
	const grid = screen.getByRole("grid");
	const cells = within(grid).getAllByRole("cell");
	expect(cells.map((cell) => cell.textContent)).toEqual([
		"9007199254740993",
		"0.10",
		"false",
	]);
	expect(grid.querySelector("tbody tr")?.getAttribute("aria-rowindex")).toBe(
		"2",
	);

	fireEvent.click(screen.getByRole("button", { name: "9007199254740993" }));
	expect(cells[0]?.getAttribute("data-selected")).toBe("true");
	expect(cells[1]?.getAttribute("data-selected")).toBe("false");
	const live = container.querySelector("[aria-live=polite]");
	expect(live?.textContent).toContain("Id · Row 1");
	expect(live?.textContent).toContain("9007199254740993");
});
