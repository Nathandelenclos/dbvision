import { and, desc, eq } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import { chatConversation, chatMessage } from "../../db/schema.ts";
import type {
	ConnectionScope,
	ConversationScope,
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
): ConversationRepository {
	return {
		async list(scope) {
			return db
				.select(summary)
				.from(chatConversation)
				.where(connectionFilter(scope))
				.orderBy(desc(chatConversation.updatedAt), desc(chatConversation.id))
				.all();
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
				.all();
			return { ...conversation, messages };
		},
		async create({ userId, connectionId, conversationId }, title) {
			const now = new Date();
			db.insert(chatConversation)
				.values({
					id: conversationId,
					userId,
					connectionId,
					title,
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
							messages.map((message, offset) => ({
								...message,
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
