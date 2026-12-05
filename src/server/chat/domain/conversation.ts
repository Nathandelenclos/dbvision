export interface ConnectionScope {
	userId: string;
	connectionId: string;
}

export interface ConversationScope extends ConnectionScope {
	conversationId: string;
}

export type ChatPart =
	| { type: "text"; text: string }
	| {
			type: "tool";
			name: string;
			sql?: string;
			chartSpec?: unknown;
			rowCount?: number;
			errorCode?: string;
	  };

export interface ChatMessage {
	id: string;
	role: "user" | "assistant";
	parts: ChatPart[];
	unreadable?: true;
}

export interface ConversationSummary {
	id: string;
	title: string;
	createdAt: Date;
	updatedAt: Date;
}

export interface Conversation extends ConversationSummary {
	messages: ChatMessage[];
}

export function conversationTitle(firstMessage: string) {
	return Array.from(firstMessage.replace(/\s+/g, " ")).slice(0, 80).join("");
}
