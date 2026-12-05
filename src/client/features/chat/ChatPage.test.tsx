import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	RouterContextProvider,
} from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { createUIMessageStreamResponse, type UIMessageChunk } from "ai";
import { afterEach, expect, it, vi } from "vitest";
import { createAppRouter } from "../../router.tsx";
import { type Session, sessionQuery } from "../auth/index.ts";
import * as rows from "../rows/index.ts";
import { ChatPage } from "./ChatPage.tsx";

const first = { id: "first", title: "First conversation" };
const second = { id: "second", title: "Second conversation" };
const damaged = { id: "damaged", title: "Unreadable conversation" };
const sql = "select id from orders";

function streamedAnswer(id: string) {
	const stream = new TransformStream<UIMessageChunk>();
	return {
		writer: stream.writable.getWriter(),
		response: createUIMessageStreamResponse({
			stream: stream.readable,
			headers: { "X-Conversation-Id": id },
		}),
	};
}

function visit(
	configured = true,
	storedTool = { name: "run_query", sql, rowCount: 2 },
) {
	let conversations = [first, second, damaged];
	const send = vi.fn<(request: RequestInit) => Response>();
	const remove = vi.fn(() => {
		conversations = [second, damaged];
		return new Response(null, { status: 204 });
	});
	const fetch = vi.fn(async (url: string, init?: RequestInit) => {
		if (url.endsWith("/llm-settings")) return Response.json({ configured });
		if (url.endsWith("/reporting"))
			return Response.json({ aiDataMode: "schema" });
		if (url.endsWith("/chat") && init) return send(init);
		if (url.endsWith("/conversations")) return Response.json(conversations);
		if (url.endsWith("/conversations/first") && init?.method === "DELETE")
			return remove();
		if (url.endsWith("/conversations/first")) {
			return Response.json({
				...first,
				messages: [
					{
						id: "saved-answer",
						role: "assistant",
						parts: [
							{ type: "text", text: "Saved first answer" },
							{ type: "tool", ...storedTool },
							{
								type: "tool",
								name: "sample_rows",
								errorCode: "table-not-found",
							},
						],
					},
				],
			});
		}
		if (url.endsWith("/conversations/damaged")) {
			return Response.json({
				...damaged,
				messages: [
					{
						id: "readable",
						role: "user",
						parts: [{ type: "text", text: "Kept" }],
					},
					{ id: "sealed", role: "assistant", parts: [], unreadable: true },
				],
			});
		}
		if (url.endsWith("/conversations/second")) {
			return Response.json({
				...second,
				messages: [
					{
						id: "second-answer",
						role: "assistant",
						parts: [{ type: "text", text: "Saved second answer" }],
					},
				],
			});
		}
		return new Response(null, { status: 404 });
	});
	vi.stubGlobal("fetch", fetch);
	const client = new QueryClient();
	client.setQueryData(sessionQuery.queryKey, {
		user: { id: "ada" },
	} as Session);
	const history = createMemoryHistory({
		initialEntries: ["/connections/reporting/chat"],
	});
	const router = createAppRouter(client, history);
	render(
		<QueryClientProvider client={client}>
			<RouterContextProvider router={router}>
				<ChatPage userId="ada" connectionId="reporting" />
			</RouterContextProvider>
		</QueryClientProvider>,
	);
	return { send, remove, fetch, history };
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function open(title: string) {
	fireEvent.click(await screen.findByRole("button", { name: title }));
}

async function messageField() {
	return screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
}

it("sends only the new message and resumes using the response's conversation ID", async () => {
	const { send } = visit();
	const { writer, response } = streamedAnswer("created");
	send
		.mockReturnValueOnce(response)
		.mockReturnValueOnce(
			Response.json({ error: "Invalid chat request" }, { status: 400 }),
		);
	const field = await messageField();
	expect(field.maxLength).toBe(8_000);
	expect(screen.getByText("AI sees: schema only")).toBeDefined();
	fireEvent.change(field, { target: { value: "Count\norders" } });
	expect(fireEvent.keyDown(field, { key: "Enter", shiftKey: true })).toBe(true);
	expect(send).not.toHaveBeenCalled();
	fireEvent.keyDown(field, { key: "Enter" });
	await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
	expect(JSON.parse(String(send.mock.calls[0]?.[0].body))).toEqual({
		message: "Count\norders",
	});
	expect(screen.getByText("Count orders")).toBeDefined();
	await writer.write({ type: "start", messageId: "live-answer" });
	await writer.write({ type: "text-start", id: "answer" });
	await writer.write({ type: "text-delta", id: "answer", delta: "There are" });
	const partial = await screen.findByText("There are");
	expect(partial.closest('[aria-live="polite"]')).toBeTruthy();
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled,
	).toBe(true);
	await writer.write({ type: "text-delta", id: "answer", delta: " 2 orders." });
	await writer.write({ type: "text-end", id: "answer" });
	await writer.close();
	await screen.findByText("There are 2 orders.");
	fireEvent.change(field, { target: { value: "And yesterday?" } });
	await waitFor(() =>
		expect(
			screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled,
		).toBe(false),
	);
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
	expect(JSON.parse(String(send.mock.calls[1]?.[0].body))).toEqual({
		conversationId: "created",
		message: "And yesterday?",
	});
	await screen.findByRole("alert");
	expect(document.activeElement).toBe(field);
});

async function showOrders() {
	const { send } = visit();
	const { writer, response } = streamedAnswer("created");
	send.mockReturnValue(response);
	const field = await messageField();
	fireEvent.change(field, { target: { value: "Show orders" } });
	fireEvent.keyDown(field, { key: "Enter" });
	await writer.write({ type: "start", messageId: "live-answer" });
	await writer.write({
		type: "tool-input-available",
		toolCallId: "tool",
		toolName: "run_query",
		input: { sql },
	});
	await writer.write({
		type: "tool-output-available",
		toolCallId: "tool",
		output: {
			ok: true,
			value: {
				columns: [{ name: "id", kind: "number" }],
				rows: [[1]],
				truncated: false,
			},
		},
	});
	await writer.close();
}

it("shows live tabular output with its SQL and row count", async () => {
	await showOrders();
	await screen.findByRole("grid", { name: "Results" });
	expect(screen.getByText(sql)).toBeDefined();
	expect(screen.getByText("1 row")).toBeDefined();
});

it("keeps the composer available if the transcript cannot render a result", async () => {
	vi.spyOn(rows, "ResultGrid").mockImplementation(() => {
		throw new Error("Grid render failed");
	});
	await showOrders();
	const error = await screen.findByRole("alert");
	expect(error.textContent).toBe(
		"Could not display the conversation messages.",
	);
	expect(await messageField()).toBeDefined();
	await waitFor(() => {
		expect(
			screen.getByRole<HTMLButtonElement>("button", {
				name: "New conversation",
			}).disabled,
		).toBe(false);
	});
	await open("New conversation");
	expect(screen.queryByRole("alert")).toBeNull();
});

it("opens, switches and starts a fresh conversation", async () => {
	const { send } = visit();
	send.mockReturnValue(
		Response.json({ error: "Invalid chat request" }, { status: 400 }),
	);
	await open(first.title);
	await screen.findByText("Saved first answer");
	expect(screen.getByText("2 rows")).toBeDefined();
	expect(screen.getByText("table-not-found")).toBeDefined();
	expect(screen.queryByRole("grid")).toBeNull();
	await open(second.title);
	await screen.findByText("Saved second answer");
	expect(screen.queryByText("Saved first answer")).toBeNull();
	const field = await messageField();
	expect(document.activeElement).toBe(field);
	fireEvent.change(field, { target: { value: "Follow up" } });
	fireEvent.keyDown(field, { key: "Enter" });
	await screen.findByRole("alert");
	expect(JSON.parse(String(send.mock.calls[0]?.[0].body))).toEqual({
		conversationId: second.id,
		message: "Follow up",
	});
	await open("New conversation");
	expect(screen.queryByText("Saved second answer")).toBeNull();
	expect((await messageField()).value).toBe("");
});

it("shows a placeholder for unreadable messages and keeps the readable ones", async () => {
	visit();
	await open(damaged.title);
	await screen.findByText("Kept");
	expect(screen.getByText("This message could not be read.")).toBeDefined();
	expect((await messageField()).disabled).toBe(false);
});

it("deletes a conversation only after confirmation and returns focus to the composer", async () => {
	const { remove } = visit();
	await open(first.title);
	await screen.findByText("Saved first answer");
	const confirm = vi
		.spyOn(window, "confirm")
		.mockReturnValueOnce(false)
		.mockReturnValueOnce(true);
	const button = screen.getByRole("button", { name: "Delete conversation" });
	fireEvent.click(button);
	expect(remove).not.toHaveBeenCalled();
	fireEvent.click(button);
	await waitFor(() =>
		expect(screen.queryByRole("button", { name: first.title })).toBeNull(),
	);
	expect(confirm).toHaveBeenCalledTimes(2);
	expect(remove).toHaveBeenCalledOnce();
	expect(screen.queryByText("Saved first answer")).toBeNull();
	expect(document.activeElement).toBe(await messageField());
});

it.each(["run_query", "render_chart"])(
	"opens stored %s SQL in the editor without executing it or putting it in the URL",
	async (name) => {
		const chartSpec = {
			type: "kpi",
			title: "Orders",
			sql,
			value: "id",
			aggregation: "count",
		};
		const part = {
			name,
			sql,
			rowCount: 2,
			...(name === "render_chart" && { chartSpec }),
		};
		const { history, fetch } = visit(true, part);
		await open(first.title);
		const rerun = await screen.findByRole("link", { name: "Rerun" });
		if (name === "render_chart")
			expect(screen.getByText(chartSpec.title)).toBeDefined();
		expect(rerun.getAttribute("href")).toBe("/connections/reporting/sql");
		fireEvent.click(rerun);
		await waitFor(() =>
			expect(history.location.pathname).toBe("/connections/reporting/sql"),
		);
		expect(history.location.state).toMatchObject({
			chatSql: { connectionId: "reporting", sql },
		});
		expect(fetch.mock.calls.some(([url]) => url.endsWith("/query"))).toBe(
			false,
		);
	},
);

it("links to AI settings when a key is missing", async () => {
	visit(false);
	const settings = await screen.findByRole("link", { name: "Configure AI" });
	expect(settings.getAttribute("href")).toBe("/settings/ai");
	expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
});

it.each([
	[400, "Invalid chat request"],
	[413, "Request body too large"],
])("explains status %i and keeps the unsent draft", async (status, error) => {
	const { send } = visit();
	send.mockReturnValue(Response.json({ error }, { status }));
	const field = await messageField();
	fireEvent.change(field, { target: { value: "Count orders" } });
	fireEvent.keyDown(field, { key: "Enter" });
	expect((await screen.findByRole("alert")).textContent).toContain(error);
	expect(field.value).toBe("Count orders");
	expect(screen.queryByText("Count orders", { selector: "p" })).toBeNull();
});
