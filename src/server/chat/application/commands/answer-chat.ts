import type { ConnectionViews } from "../../../connections/application/index.ts";
import type {
	ToolConnections,
	ToolContext,
} from "../../../tools/application/index.ts";

type ChatConnection = Pick<
	NonNullable<Awaited<ReturnType<ConnectionViews["get"]>>>,
	"id" | "name" | "engine"
>;

export type StreamAnswer<Reply> = (input: {
	connection: ChatConnection;
	message: string;
	signal: AbortSignal;
	tools: ToolContext;
}) => Reply;

export interface ChatDeps<Reply> {
	findConnection: ConnectionViews["get"];
	connections: ToolConnections;
	getAnswer(userId: string): StreamAnswer<Reply> | undefined;
}

export async function answerChat<Reply>(
	deps: ChatDeps<Reply>,
	{
		userId,
		connectionId,
		message,
		signal,
	}: {
		userId: string;
		connectionId: string;
		message: string;
		signal: AbortSignal;
	},
) {
	const connection = await deps.findConnection(userId, connectionId);
	if (!connection) return { error: "connection-not-found" } as const;

	const answer = deps.getAnswer(userId);
	if (!answer) return { error: "llm-not-configured" } as const;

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
		reply: answer({
			connection: current,
			message,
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
