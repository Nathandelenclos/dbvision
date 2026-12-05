import { and, desc, eq } from "drizzle-orm";
import { rowAssociatedData } from "../../crypto/row-context.ts";
import type { createSecretBox, SealedSecret } from "../../crypto/secret-box.ts";
import type { MetadataDatabase } from "../../db/index.ts";
import { chatConversation, chatMessage } from "../../db/schema.ts";
import type {
	ChatMessage,
	ConnectionScope,
	ConversationScope,
	ConversationSummary,
} from "../domain/conversation.ts";
import type { ConversationRepository } from "../domain/conversation-repository.ts";

const summary = {
	id: chatConversation.id,
	title: chatConversation.title,
	createdAt: chatConversation.createdAt,
	updatedAt: chatConversation.updatedAt,
};

function connectionFilter({ userId, connectionId }: ConnectionScope) {
	return and(
		eq(chatConversation.userId, userId),
		eq(chatConversation.connectionId, connectionId),
	);
}

function conversationFilter(scope: ConversationScope) {
	return and(
		connectionFilter(scope),
		eq(chatConversation.id, scope.conversationId),
	);
}

export function createDrizzleConversationRepository(
	db: MetadataDatabase,
	box: ReturnType<typeof createSecretBox>,
): ConversationRepository {
	function openSummary({
		title,
		...conversation
	}: Omit<ConversationSummary, "title"> & {
		title: SealedSecret;
	}): ConversationSummary {
		try {
			return {
				...conversation,
				title: box.open(
					title,
					rowAssociatedData("chat_conversation", "title", conversation.id),
				),
			};
		} catch {
			return { ...conversation, title: "Unreadable conversation" };
		}
	}

	return {
		async list(scope) {
			return db
				.select(summary)
				.from(chatConversation)
				.where(connectionFilter(scope))
				.orderBy(desc(chatConversation.updatedAt), desc(chatConversation.id))
				.all()
				.map(openSummary);
		},
		async find(scope) {
			const conversation = db
				.select(summary)
				.from(chatConversation)
				.where(conversationFilter(scope))
				.get();
			if (!conversation) return undefined;
			const messages = db
				.select({
					id: chatMessage.id,
					role: chatMessage.role,
					parts: chatMessage.parts,
				})
				.from(chatMessage)
				.where(eq(chatMessage.conversationId, conversation.id))
				.orderBy(chatMessage.createdAt)
				.all()
				.map(({ parts, ...message }): ChatMessage => {
					try {
						const json = box.open(
							parts,
							rowAssociatedData("chat_message", "parts", message.id),
						);
						return { ...message, parts: JSON.parse(json) };
					} catch {
						return { ...message, parts: [], unreadable: true };
					}
				});
			return { ...openSummary(conversation), messages };
		},
		async create({ userId, connectionId, conversationId }, title) {
			const now = new Date();
			db.insert(chatConversation)
				.values({
					id: conversationId,
					userId,
					connectionId,
					title: box.seal(
						title,
						rowAssociatedData("chat_conversation", "title", conversationId),
					),
					createdAt: now,
					updatedAt: now,
				})
				.run();
		},
		async appendTurn(scope, [user, assistant]) {
			const filter = conversationFilter(scope);
			db.transaction(
				(tx) => {
					const conversation = tx
						.select({ updatedAt: chatConversation.updatedAt })
						.from(chatConversation)
						.where(filter)
						.get();
					// The owner can delete a conversation while a reply is streaming.
					if (!conversation) return;
					// Keep the turn ordered even if streams finish in the same millisecond.
					const first = Math.max(
						Date.now(),
						conversation.updatedAt.getTime() + 1,
					);
					const messages = assistant ? [user, assistant] : [user];
					tx.insert(chatMessage)
						.values(
							messages.map(({ id, role, parts }, offset) => ({
								id,
								role,
								parts: box.seal(
									JSON.stringify(parts),
									rowAssociatedData("chat_message", "parts", id),
								),
								conversationId: scope.conversationId,
								createdAt: new Date(first + offset),
							})),
						)
						.run();
					tx.update(chatConversation)
						.set({ updatedAt: new Date(first + messages.length - 1) })
						.where(filter)
						.run();
				},
				{ behavior: "immediate" },
			);
		},
		async remove(scope) {
			return (
				db.delete(chatConversation).where(conversationFilter(scope)).run()
					.changes > 0
			);
		},
	};
}
