import type { ConversationScope } from "../../domain/conversation.ts";
import type { ConversationRepository } from "../../domain/conversation-repository.ts";

export function deleteConversation(
	conversations: ConversationRepository,
	scope: ConversationScope,
) {
	return conversations.remove(scope);
}
