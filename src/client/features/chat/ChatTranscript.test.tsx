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
	expect(rerun).toHaveBeenCalledWith(sql);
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

const hostile =
	"**Total** is `42`.\n\n<script>alert(1)</script> [open](javascript:alert(1)) [docs](https://example.com)";

it("renders Markdown in assistant answers and never in the user's own message", () => {
	render(
		<ChatTranscript
			history={[
				{
					id: "question",
					role: "user",
					parts: [{ type: "text", text: "Is **this** bold?" }],
				},
				{
					id: "answer",
					role: "assistant",
					parts: [{ type: "text", text: hostile }],
				},
			]}
			live={[
				{
					id: "live",
					role: "assistant",
					parts: [{ type: "text", text: "Live **answer**" }],
				},
			]}
			rerun={vi.fn()}
		/>,
	);
	const [question, answer] = screen.getAllByRole("listitem");
	expect(question?.querySelector("strong")).toBeNull();
	expect(question?.textContent).toContain("Is **this** bold?");
	expect(answer?.querySelector("strong")?.textContent).toBe("Total");
	expect(answer?.querySelector("code")?.textContent).toBe("42");
	expect(answer?.querySelector("script")).toBeNull();
	expect(answer?.textContent).toContain("<script>alert(1)</script>");
	const links = answer?.querySelectorAll("a") ?? [];
	expect(links).toHaveLength(1);
	expect(links[0]?.getAttribute("href")).toBe("https://example.com");
	expect(screen.getByText("answer").tagName).toBe("STRONG");
});

it("tells the user from the assistant by label and layout", () => {
	render(
		<ChatTranscript
			history={[
				{ id: "q", role: "user", parts: [{ type: "text", text: "Hi" }] },
				{
					id: "a",
					role: "assistant",
					parts: [{ type: "text", text: "Hello" }],
				},
			]}
			live={[]}
			rerun={vi.fn()}
		/>,
	);
	const [user, assistant] = screen.getAllByRole("listitem");
	expect(user?.textContent).toContain("You");
	expect(assistant?.textContent).toContain("Assistant");
	expect(user?.className).toContain("bg-muted");
	expect(assistant?.className).not.toContain("bg-muted");
});
