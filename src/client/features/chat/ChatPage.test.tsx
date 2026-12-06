import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	RouterContextProvider,
} from "@tanstack/react-router";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { createUIMessageStreamResponse, type UIMessageChunk } from "ai";
import { afterEach, expect, it, vi } from "vitest";
import { tabStorageKey } from "../../lib/workbench-storage.ts";
import { App, createAppRouter } from "../../router.tsx";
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
	{
		mode = "schema",
		denied = false,
		saved = true,
		route,
		...scope
	}: {
		mode?: "schema" | "samples" | "results";
		denied?: boolean;
		saved?: boolean;
		route?: string;
		conversationId?: string;
		onConversationChange?: (
			id: string | undefined,
			options: { replace: boolean },
		) => void;
	} = {},
) {
	let conversations = saved ? [first, second, damaged] : [];
	const send = vi.fn<(request: RequestInit) => Response>();
	const remove = vi.fn<() => Response | Promise<Response>>(() => {
		conversations = [second, damaged];
		return new Response(null, { status: 204 });
	});
	const fetch = vi.fn(async (url: string, init?: RequestInit) => {
		const connection = {
			id: "reporting",
			name: "Reporting",
			engine: "postgres",
			host: "localhost",
			port: 5432,
			database: "sample",
			aiDataMode: mode,
		};
		if (url.endsWith("/reporting")) return Response.json(connection);
		if (url.endsWith("/connections")) return Response.json([connection]);
		if (denied && !url.endsWith("/chat") && !url.endsWith("/reporting"))
			return Response.json({ error: "unavailable-in-demo" }, { status: 403 });
		if (url.endsWith("/llm-settings")) return Response.json({ configured });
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
		user: { id: "ada", email: "ada@example.test" },
	} as Session);
	const history = createMemoryHistory({
		initialEntries: [route ?? "/connections/reporting/chat"],
	});
	const router = createAppRouter(client, history);
	const page = (props: typeof scope) => (
		<QueryClientProvider client={client}>
			<RouterContextProvider router={router}>
				<ChatPage userId="ada" connectionId="reporting" {...props} />
			</RouterContextProvider>
		</QueryClientProvider>
	);
	const view = render(
		route ? <App queryClient={client} router={router} /> : page(scope),
	);
	return {
		send,
		remove,
		fetch,
		history,
		showConversation: (conversationId?: string) =>
			view.rerender(page({ ...scope, conversationId })),
	};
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
	const chat = visit();
	const { writer, response } = streamedAnswer("created");
	chat.send.mockReturnValue(response);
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
	return chat;
}

it("shows live tabular output as a step that opens to its SQL and rows", async () => {
	await showOrders();
	const step = await screen.findByRole("button", { name: /Ran query/ });
	expect(step.getAttribute("aria-expanded")).toBe("false");
	expect(screen.queryByRole("grid")).toBeNull();
	fireEvent.click(step);
	expect(step.getAttribute("aria-expanded")).toBe("true");
	await screen.findByRole("grid", { name: "Results" });
	expect(
		within(screen.getByRole("region", { name: "Conversation" })).getByText(sql),
	).toBeDefined();
	expect(screen.getByText("1 row")).toBeDefined();
});

it("opens live query SQL in the editor without running a new query", async () => {
	const { history, fetch } = await showOrders();
	fireEvent.click(await screen.findByRole("link", { name: "Open in SQL tab" }));
	await waitFor(() =>
		expect(history.location.pathname).toBe("/connections/reporting/sql"),
	);
	expect(history.location.state).toMatchObject({
		chatSql: { connectionId: "reporting", sql },
	});
	expect(fetch.mock.calls.some(([url]) => url.endsWith("/query"))).toBe(false);
});

it("keeps the composer available if the transcript cannot render a result", async () => {
	vi.spyOn(rows, "ResultGrid").mockImplementation(() => {
		throw new Error("Grid render failed");
	});
	await showOrders();
	fireEvent.click(await screen.findByRole("button", { name: /Ran query/ }));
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
	fireEvent.click(screen.getByRole("button", { name: "Delete conversation" }));
	const dialog = await screen.findByRole("alertdialog", {
		name: `Delete “${first.title}”?`,
	});
	fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	expect(remove).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Delete conversation" }));
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Delete",
		}),
	);
	await waitFor(() =>
		expect(screen.queryByRole("button", { name: first.title })).toBeNull(),
	);
	expect(remove).toHaveBeenCalledOnce();
	expect(screen.queryByText("Saved first answer")).toBeNull();
	await waitFor(async () =>
		expect(document.activeElement).toBe(await messageField()),
	);
});

it("keeps the active tab when a deletion from another tab finishes", async () => {
	const pending = Promise.withResolvers<Response>();
	const onConversationChange = vi.fn();
	const { remove, showConversation, fetch } = visit(true, undefined, {
		conversationId: first.id,
		onConversationChange,
	});
	remove.mockReturnValueOnce(pending.promise);
	await screen.findByText("Saved first answer");
	await open("Delete conversation");
	const dialog = await screen.findByRole("alertdialog");
	fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
	await waitFor(() => expect(remove).toHaveBeenCalledOnce());
	showConversation(second.id);
	await screen.findByText("Saved second answer");
	pending.resolve(new Response(null, { status: 204 }));
	await waitFor(() =>
		expect(
			fetch.mock.calls.filter(([url]) => url.endsWith("/conversations")),
		).toHaveLength(2),
	);
	expect(onConversationChange).not.toHaveBeenCalled();
	expect(screen.getByText("Saved second answer")).toBeDefined();
});

it.each(["run_query", "render_chart"])(
	"opens stored %s SQL in the editor without executing it or putting it in the URL",
	async (name) => {
		const statement = `  ${sql}\n  order by id;\n`;
		const chartSpec = {
			type: "kpi",
			title: "Orders",
			sql: statement,
			value: "id",
			aggregation: "count",
		};
		const part = {
			name,
			sql: statement,
			rowCount: 2,
			...(name === "render_chart" && { chartSpec }),
		};
		const { history, fetch } = visit(true, part);
		await open(first.title);
		const rerun = await screen.findByRole("link", { name: "Open in SQL tab" });
		if (name === "render_chart")
			expect(screen.getByText(chartSpec.title)).toBeDefined();
		expect(rerun.getAttribute("href")).toBe("/connections/reporting/sql");
		fireEvent.click(rerun);
		await waitFor(() =>
			expect(history.location.pathname).toBe("/connections/reporting/sql"),
		);
		expect(history.location.state).toMatchObject({
			chatSql: { connectionId: "reporting", sql: statement },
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
	expect(screen.getByText("AI is not configured")).toBeDefined();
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

it("says that Enter sends and ties the hint to the field", async () => {
	visit();
	const field = await messageField();
	const hint = screen.getByText("Enter sends. Shift+Enter adds a line.");
	expect(field.getAttribute("aria-describedby")).toBe(hint.id);
});

it.each([
	["schema", "No row values.", 0],
	["samples", "up to 20 rows per tool result", 20],
	["results", "every row a query returns", 30],
] as const)(
	"explains what the assistant sees in %s mode",
	async (mode, summary, sent) => {
		visit(true, { name: "run_query", sql, rowCount: 30 }, { mode });
		await open(first.title);
		await screen.findByText("Saved first answer");
		const context = screen.getByRole("complementary", { name: "Chat context" });
		expect(within(context).getByText(new RegExp(summary))).toBeDefined();
		expect(screen.getByText(/^AI sees:/)).toBeDefined();
		const latest = within(context).getByRole("heading", {
			name: "Latest answer",
		}).parentElement as HTMLElement;
		expect(within(latest).getByText("Ran query")).toBeDefined();
		expect(within(latest).getByText("30 rows returned")).toBeDefined();
		expect(within(latest).getByText("Failed")).toBeDefined();
		expect(within(latest).getByText(sql)).toBeDefined();
		expect(
			within(latest).getByText(/Rows this mode would share/),
		).toBeDefined();
		expect(within(latest).getByText(String(sent))).toBeDefined();
	},
);

it("lists no steps before the first answer", async () => {
	visit();
	await messageField();
	expect(screen.getByText(/No steps yet/)).toBeDefined();
	expect(screen.getByText(/Ask a question about this database/)).toBeDefined();
});

it("explains the empty conversation list and what the steps list will show", async () => {
	visit(true, undefined, { saved: false });
	expect(await screen.findByText("No saved conversations.")).toBeDefined();
	expect(
		screen.getByText("Send a message to start one. It is saved here."),
	).toBeDefined();
	expect(screen.getByText("No steps yet.")).toBeDefined();
	expect(
		screen.getByRole("button", { name: "New conversation" }),
	).toBeDefined();
	expect(
		screen.queryByRole("button", { name: "Delete conversation" }),
	).toBeNull();
});

it("names a failed step in words and keeps its code as a detail", async () => {
	visit();
	await open(first.title);
	await screen.findByText("Saved first answer");
	expect(screen.getByText("The table was not found.")).toBeDefined();
	expect(screen.getByText("table-not-found").tagName).toBe("CODE");
});

it("opens the conversation of the URL and follows it when it changes", async () => {
	const { showConversation } = visit(true, undefined, {
		conversationId: first.id,
	});
	await screen.findByText("Saved first answer");
	expect(
		screen
			.getByRole("button", { name: first.title })
			.getAttribute("aria-pressed"),
	).toBe("true");
	showConversation(second.id);
	await screen.findByText("Saved second answer");
	expect(screen.queryByText("Saved first answer")).toBeNull();
	showConversation(undefined);
	await waitFor(() =>
		expect(screen.queryByText("Saved second answer")).toBeNull(),
	);
	expect(
		screen.getByRole("heading", { name: "New conversation" }),
	).toBeDefined();
});

it("reports the opened, new and created conversations to the URL", async () => {
	const onConversationChange = vi.fn();
	const { send } = visit(true, undefined, { onConversationChange });
	await open(first.title);
	expect(onConversationChange).toHaveBeenLastCalledWith(first.id, {
		replace: false,
	});
	await open("New conversation");
	expect(onConversationChange).toHaveBeenLastCalledWith(undefined, {
		replace: false,
	});
	const { response } = streamedAnswer("created");
	send.mockReturnValue(response);
	const field = await messageField();
	fireEvent.change(field, { target: { value: "Hello" } });
	fireEvent.keyDown(field, { key: "Enter" });
	await waitFor(() =>
		expect(onConversationChange).toHaveBeenLastCalledWith("created", {
			replace: true,
		}),
	);
});

it("titles the workbench tab with the open conversation", async () => {
	visit(true, undefined, {
		route: `/connections/reporting/chat?conversation=${first.id}`,
	});
	await screen.findByText("Saved first answer");
	const tab = await screen.findByRole("link", { name: `${first.title} tab` });
	expect(tab.getAttribute("href")).toBe(
		`/connections/reporting/chat?conversation=${first.id}`,
	);
	expect(
		screen
			.getAllByRole("heading", { level: 1 })
			.map((node) => node.textContent),
	).toEqual([first.title]);
});

function seedTabs(ids: Record<string, { title: string; href: string }>) {
	localStorage.setItem(
		tabStorageKey("ada", "reporting"),
		JSON.stringify(
			Object.entries(ids).map(([id, tab]) => ({
				id,
				kind: id.split(":")[0],
				...tab,
			})),
		),
	);
}

const chatHref = (id: string) =>
	`/connections/reporting/chat?conversation=${id}`;

it("closes the tab of a deleted conversation and leaves the other tabs alone", async () => {
	localStorage.clear();
	seedTabs({
		"sql:1": { title: "SQL", href: "/connections/reporting/sql" },
		[`chat:${first.id}`]: { title: first.title, href: chatHref(first.id) },
		[`chat:${second.id}`]: { title: second.title, href: chatHref(second.id) },
	});
	const { history } = visit(true, undefined, { route: chatHref(first.id) });
	await screen.findByText("Saved first answer");
	await screen.findByRole("link", { name: `${first.title} tab` });
	await open("Delete conversation");
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Delete",
		}),
	);

	await waitFor(() =>
		expect(
			screen.queryByRole("link", { name: `${first.title} tab` }),
		).toBeNull(),
	);
	expect(history.location.pathname).toBe("/connections/reporting/chat");
	expect(history.location.search).toBe("");
	const tabs = within(screen.getByRole("navigation", { name: "Open tabs" }));
	expect(tabs.getByRole("link", { name: "SQL tab" })).toBeDefined();
	expect(tabs.getByRole("link", { name: `${second.title} tab` })).toBeDefined();
	expect(
		tabs.getByRole("link", { name: "Chat tab" }).getAttribute("aria-current"),
	).toBe("page");
	const stored = JSON.parse(
		localStorage.getItem(tabStorageKey("ada", "reporting")) ?? "[]",
	) as { id: string }[];
	expect(stored.map(({ id }) => id)).toEqual([
		"sql:1",
		`chat:${second.id}`,
		"chat:new",
	]);
});

it("keeps the tab the user moved to when a deletion finishes later", async () => {
	localStorage.clear();
	seedTabs({
		[`chat:${first.id}`]: { title: first.title, href: chatHref(first.id) },
		[`chat:${second.id}`]: { title: second.title, href: chatHref(second.id) },
	});
	const pending = Promise.withResolvers<Response>();
	const { remove, history } = visit(true, undefined, {
		route: chatHref(first.id),
	});
	remove.mockReturnValueOnce(pending.promise);
	await screen.findByText("Saved first answer");
	await open("Delete conversation");
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Delete",
		}),
	);
	await waitFor(() => expect(remove).toHaveBeenCalledOnce());
	act(() => history.push(chatHref(second.id)));
	await screen.findByText("Saved second answer");
	pending.resolve(new Response(null, { status: 204 }));

	await waitFor(() =>
		expect(
			screen.queryByRole("link", { name: `${first.title} tab` }),
		).toBeNull(),
	);
	expect(history.location.search).toBe(`?conversation=${second.id}`);
	expect(
		screen
			.getByRole("link", { name: `${second.title} tab` })
			.getAttribute("aria-current"),
	).toBe("page");
	expect(screen.getByText("Saved second answer")).toBeDefined();
});

it("removes the saved tab while the user is outside the connection", async () => {
	localStorage.clear();
	seedTabs({
		[`chat:${first.id}`]: { title: first.title, href: chatHref(first.id) },
		[`chat:${second.id}`]: { title: second.title, href: chatHref(second.id) },
	});
	const pending = Promise.withResolvers<Response>();
	const { remove, history } = visit(true, undefined, {
		route: chatHref(first.id),
	});
	remove.mockReturnValueOnce(pending.promise);
	await screen.findByText("Saved first answer");
	await open("Delete conversation");
	fireEvent.click(
		within(await screen.findByRole("alertdialog")).getByRole("button", {
			name: "Delete",
		}),
	);
	await waitFor(() => expect(remove).toHaveBeenCalledOnce());
	act(() => history.push("/settings/account"));
	await screen.findByRole("heading", { name: "Account and appearance" });
	pending.resolve(new Response(null, { status: 204 }));

	await waitFor(() => {
		const stored = JSON.parse(
			localStorage.getItem(tabStorageKey("ada", "reporting")) ?? "[]",
		) as { id: string }[];
		expect(stored.map(({ id }) => id)).toEqual([`chat:${second.id}`]);
	});
	expect(history.location.pathname).toBe("/settings/account");
	act(() => history.push(chatHref(second.id)));
	await screen.findByText("Saved second answer");
	expect(screen.queryByRole("link", { name: `${first.title} tab` })).toBeNull();
});

it("explains that AI is turned off when the server refuses the chat routes", async () => {
	visit(true, undefined, { denied: true });
	expect(
		await screen.findByRole("heading", {
			name: "AI is not available on this instance",
		}),
	).toBeDefined();
	expect(screen.queryByRole("textbox")).toBeNull();
	expect(screen.queryByRole("alert")).toBeNull();
	expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("keeps the draft and explains a refused message", async () => {
	const { send } = visit();
	send.mockReturnValue(
		Response.json({ error: "unavailable-in-demo" }, { status: 403 }),
	);
	const field = await messageField();
	fireEvent.change(field, { target: { value: "Count orders" } });
	fireEvent.keyDown(field, { key: "Enter" });
	expect((await screen.findByRole("alert")).textContent).toBe(
		"AI is not available on this instance.",
	);
	expect(field.value).toBe("Count orders");
	expect(field.readOnly).toBe(true);
	expect(
		screen.getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled,
	).toBe(true);
});

it("keeps the conversations and the context one tap away on a phone", async () => {
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener() {},
		removeEventListener() {},
	}));
	visit();
	await messageField();
	expect(
		screen.queryByRole("complementary", { name: "Chat context" }),
	).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Conversations" }));
	const dialog = await screen.findByRole("dialog", { name: "Conversations" });
	expect(
		within(dialog).getByRole("complementary", { name: "Chat context" }),
	).toBeDefined();
	fireEvent.click(
		await within(dialog).findByRole("button", { name: second.title }),
	);
	await screen.findByText("Saved second answer");
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps the context current and lets a phone recover from a missing conversation", async () => {
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener() {},
		removeEventListener() {},
	}));
	const { showConversation } = visit(true, undefined, {
		conversationId: first.id,
	});
	await screen.findByText("Saved first answer");
	showConversation("missing");
	expect((await screen.findByRole("alert")).textContent).toBe(
		"Could not load the conversation.",
	);
	await open("Conversations");
	const dialog = await screen.findByRole("dialog", { name: "Conversations" });
	expect(within(dialog).getByText(/No steps yet/)).toBeDefined();
	fireEvent.click(within(dialog).getByRole("button", { name: second.title }));
	await screen.findByText("Saved second answer");
});
