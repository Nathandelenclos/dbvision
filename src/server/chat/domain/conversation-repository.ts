import type {
	ChatMessage,
	ConnectionScope,
	Conversation,
	ConversationScope,
	ConversationSummary,
} from "./conversation.ts";

export interface ConversationRepository {
	list(scope: ConnectionScope): Promise<ConversationSummary[]>;
	find(scope: ConversationScope): Promise<Conversation | undefined>;
	create(scope: ConversationScope, title: string): Promise<void>;
	appendTurn(
		scope: ConversationScope,
		messages: [ChatMessage, ChatMessage?],
	): Promise<void>;
	remove(scope: ConversationScope): Promise<boolean>;
}
