import { queryOptions } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import type { InferResponseType } from "hono/client";
import { api, requireOk } from "../../api.ts";
import { RequestError } from "../../lib/request-error.ts";
import { retryTransient } from "../auth/index.ts";

const chat = api.api.connections[":id"].chat;
const conversations = chat.conversations;
const conversation = conversations[":conversationId"];

export type Conversation = InferResponseType<typeof conversation.$get, 200>;
export type ConversationSummary = InferResponseType<
	typeof conversations.$get,
	200
>[number];

export function conversationsQuery(userId: string, connectionId: string) {
	return queryOptions({
		queryKey: ["chat-conversations", userId, connectionId] as const,
		retry: retryTransient,
		queryFn: async ({ signal }) => {
			const response = await conversations.$get(
				{ param: { id: encodeURIComponent(connectionId) } },
				{ init: { signal } },
			);
			if (!response.ok)
				throw new RequestError(
					"Could not load conversations.",
					response.status,
				);
			return response.json();
		},
	});
}

function conversationParams(connectionId: string, conversationId: string) {
	return {
		id: encodeURIComponent(connectionId),
		conversationId: encodeURIComponent(conversationId),
	};
}

export function conversationQuery(
	userId: string,
	connectionId: string,
	conversationId: string,
) {
	return queryOptions({
		queryKey: [
			...conversationsQuery(userId, connectionId).queryKey,
			conversationId,
		] as const,
		retry: retryTransient,
		gcTime: 0,
		queryFn: async ({ signal }) => {
			const response = await conversation.$get(
				{ param: conversationParams(connectionId, conversationId) },
				{ init: { signal } },
			);
			if (!response.ok)
				throw new RequestError(
					"Could not load the conversation.",
					response.status,
				);
			return response.json();
		},
	});
}

export async function deleteConversation(
	connectionId: string,
	conversationId: string,
) {
	const response = await conversation.$delete({
		param: conversationParams(connectionId, conversationId),
	});
	requireOk(response, "Could not delete the conversation.");
}

const refusedMessages: Partial<Record<number, string>> = {
	400: "Invalid chat request. Enter a message of 8,000 characters or fewer.",
	403: "AI is not available on this instance.",
	404: "The connection or conversation could not be found.",
	409: "Configure AI before sending a message.",
	413: "Request body too large.",
};

export function chatTransport(
	connectionId: string,
	conversationId: string | undefined,
	onAccepted: (id: string) => void,
) {
	return new DefaultChatTransport({
		api: chat.$path({ param: { id: encodeURIComponent(connectionId) } }),
		prepareSendMessagesRequest: ({ body }) => ({
			body: { conversationId, message: body?.message },
		}),
		fetch: async (url, init) => {
			const response = await fetch(url, init);
			requireOk(
				response,
				refusedMessages[response.status] ??
					"Could not send the message. Try again.",
			);
			const id = response.headers.get("X-Conversation-Id");
			if (!id)
				throw new RequestError(
					"The chat response did not identify a conversation.",
					response.status,
				);
			conversationId = id;
			onAccepted(id);
			return response;
		},
	});
}
