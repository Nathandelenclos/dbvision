import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import type { UIMessage } from "ai";
import { afterEach, expect, it, vi } from "vitest";
import { ChatTranscript } from "./ChatTranscript.tsx";

const echarts = vi.hoisted(() => ({
	load: vi.fn(),
	setOption: vi.fn(),
	dispose: vi.fn(),
}));

vi.mock("echarts/core", () => {
	echarts.load();
	return {
		use: vi.fn(),
		init: () => ({ ...echarts, resize: vi.fn() }),
	};
});

const sql = "SELECT day, amount FROM sales";
const spec = {
	type: "bar",
	title: "Daily sales",
	sql,
	x: "day",
	y: ["amount"],
	aggregation: "none",
};
const columns = [
	{ name: "day", kind: "text" },
	{ name: "amount", kind: "number" },
];

function chartAnswer(inputSpec = spec): UIMessage[] {
	return [
		{
			id: "answer",
			role: "assistant",
			parts: [
				{
					type: "dynamic-tool",
					toolName: "render_chart",
					toolCallId: "chart",
					state: "output-available",
					input: { spec: inputSpec },
					output: {
						ok: true,
						value: {
							spec: inputSpec,
							columns,
							rows: [["Monday", 4]],
							truncated: false,
						},
					},
				},
			],
		},
	];
}

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("loads the chart library only for a live chart and offers an accessible full-size view", async () => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	const rerun = vi.fn();
	const view = render(<ChatTranscript live={[]} history={[]} rerun={rerun} />);
	expect(echarts.load).not.toHaveBeenCalled();
	view.rerender(
		<ChatTranscript live={chartAnswer()} history={[]} rerun={rerun} />,
	);
	const chart = await screen.findByRole("img", { name: "Daily sales" });
	expect(chart.getAttribute("aria-describedby")).toBeTruthy();
	await waitFor(() =>
		expect(echarts.setOption).toHaveBeenCalledWith(
			expect.objectContaining({ animation: false }),
		),
	);
	expect(echarts.load).toHaveBeenCalledOnce();
	const open = screen.getByRole("button", { name: "View full-size chart" });
	const dialog = screen.getByRole<HTMLDialogElement>("dialog", {
		hidden: true,
	});
	Object.assign(dialog, {
		showModal: () => {
			dialog.open = true;
		},
		close: () => {
			dialog.open = false;
			fireEvent(dialog, new Event("close"));
		},
	});
	open.focus();
	fireEvent.click(open);
	expect(screen.getByRole("dialog", { name: "Daily sales" })).toBe(dialog);
	fireEvent.click(
		screen.getByRole("button", { name: "Close full-size chart" }),
	);
	expect(dialog.open).toBe(false);
	expect(document.activeElement).toBe(open);
	view.unmount();
	expect(echarts.dispose).toHaveBeenCalled();
});

it("shows a readable error for invalid chart output", () => {
	render(
		<ChatTranscript
			live={chartAnswer({ ...spec, type: "invalid" })}
			history={[]}
			rerun={vi.fn()}
		/>,
	);
	expect(screen.getByRole("alert").textContent).toBe(
		"Could not display this chart.",
	);
});
