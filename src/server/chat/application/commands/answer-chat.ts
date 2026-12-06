import type { ConnectionViews } from "../../../connections/application/index.ts";
import type { RequireFeature } from "../../../demo/application/index.ts";
import type {
	ToolConnections,
	ToolContext,
} from "../../../tools/application/index.ts";
import {
	type ChatMessage,
	type ChatPart,
	conversationTitle,
} from "../../domain/conversation.ts";
import type { ConversationRepository } from "../../domain/conversation-repository.ts";

type ChatConnection = Pick<
	NonNullable<Awaited<ReturnType<ConnectionViews["get"]>>>,
	"id" | "name" | "engine"
>;

export type StreamAnswer<Reply> = (input: {
	connection: ChatConnection;
	messages: ChatMessage[];
	assistantMessageId: string;
	saveAnswer(parts: ChatPart[]): Promise<void>;
	signal: AbortSignal;
	tools: ToolContext;
}) => Promise<Reply>;

export interface ChatDeps<Reply> {
	findConnection: ConnectionViews["get"];
	connections: ToolConnections;
	conversations: ConversationRepository;
	createId(): string;
	getAnswer(userId: string): StreamAnswer<Reply> | undefined;
	/** Refuses the chat on a public demo, before it does anything (ADR-0019). */
	requireFeature: RequireFeature;
}

export async function answerChat<Reply>(
	deps: ChatDeps<Reply>,
	{
		userId,
		connectionId,
		conversationId,
		message,
		signal,
	}: {
		userId: string;
		connectionId: string;
		conversationId?: string;
		message: string;
		signal: AbortSignal;
	},
) {
	deps.requireFeature("ai");
	const connection = await deps.findConnection(userId, connectionId);
	if (!connection) return { error: "connection-not-found" } as const;

	const scope = {
		userId,
		connectionId,
		conversationId: conversationId ?? deps.createId(),
	};
	const conversation = conversationId
		? await deps.conversations.find(scope)
		: undefined;
	if (conversationId && !conversation)
		return { error: "conversation-not-found" } as const;

	const answer = deps.getAnswer(userId);
	if (!answer) return { error: "llm-not-configured" } as const;

	if (!conversation)
		await deps.conversations.create(scope, conversationTitle(message));
	const userMessage: ChatMessage = {
		id: deps.createId(),
		role: "user",
		parts: [{ type: "text", text: message }],
	};
	const assistantMessageId = deps.createId();

	const { id, name, engine } = connection;
	const current = { id, name, engine };
	const port = deps.connections;
	function withinConnection<
		Scope extends { userId: string; connectionId: string },
		Result,
	>(read: (scope: Scope) => Promise<Result>) {
		return async (scope: Scope) =>
			scope.userId === userId && scope.connectionId === id
				? read(scope)
				: undefined;
	}

	return {
		conversationId: scope.conversationId,
		reply: await answer({
			connection: current,
			messages: [
				...(conversation?.messages.filter((message) => !message.unreadable) ??
					[]),
				userMessage,
			],
			assistantMessageId,
			saveAnswer: (parts) =>
				deps.conversations.appendTurn(
					scope,
					parts.length > 0
						? [
								userMessage,
								{ id: assistantMessageId, role: "assistant", parts },
							]
						: [userMessage],
				),
			signal,
			tools: {
				userId,
				origin: "chat",
				connections: {
					list: async () => [current],
					aiDataMode: withinConnection(port.aiDataMode),
					listTables: withinConnection(port.listTables),
					describeTable: withinConnection(port.describeTable),
					sampleRows: withinConnection(port.sampleRows),
					runQuery: withinConnection(port.runQuery),
				},
			},
		}),
	};
}
