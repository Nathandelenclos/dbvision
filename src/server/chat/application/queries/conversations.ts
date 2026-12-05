import type { ConnectionViews } from "../../../connections/application/index.ts";
import type {
	ConnectionScope,
	ConversationScope,
} from "../../domain/conversation.ts";
import type { ConversationRepository } from "../../domain/conversation-repository.ts";

export async function listConversations(
	deps: {
		findConnection: ConnectionViews["get"];
		conversations: ConversationRepository;
	},
	scope: ConnectionScope,
) {
	if (!(await deps.findConnection(scope.userId, scope.connectionId))) return;
	return deps.conversations.list(scope);
}

export function getConversation(
	conversations: ConversationRepository,
	scope: ConversationScope,
) {
	return conversations.find(scope);
}
