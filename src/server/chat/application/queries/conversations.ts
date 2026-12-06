import type { ConnectionViews } from "../../../connections/application/index.ts";
import type { RequireFeature } from "../../../demo/application/index.ts";
import type {
	ConnectionScope,
	ConversationScope,
} from "../../domain/conversation.ts";
import type { ConversationRepository } from "../../domain/conversation-repository.ts";

export async function listConversations(
	deps: {
		findConnection: ConnectionViews["get"];
		conversations: ConversationRepository;
		requireFeature: RequireFeature;
	},
	scope: ConnectionScope,
) {
	deps.requireFeature("ai");
	if (!(await deps.findConnection(scope.userId, scope.connectionId))) return;
	return deps.conversations.list(scope);
}

export function getConversation(
	deps: {
		conversations: ConversationRepository;
		requireFeature: RequireFeature;
	},
	scope: ConversationScope,
) {
	deps.requireFeature("ai");
	return deps.conversations.find(scope);
}
