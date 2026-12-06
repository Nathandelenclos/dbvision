import type { ConversationScope } from "../../domain/conversation.ts";
import type { ChatDeps } from "./answer-chat.ts";

export function deleteConversation(
	deps: Pick<ChatDeps<unknown>, "conversations" | "requireFeature">,
	scope: ConversationScope,
) {
	deps.requireFeature("ai");
	return deps.conversations.remove(scope);
}
