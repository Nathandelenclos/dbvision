import { createFileRoute, useLocation } from "@tanstack/react-router";
import { SqlEditorPage } from "../../../features/sql-editor/index.ts";

declare module "@tanstack/react-router" {
	interface HistoryState {
		chatSql?: { connectionId: string; sql: string };
	}
}

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/sql",
)({
	component: Sql,
});

function Sql() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const chatSql = useLocation({ select: (location) => location.state.chatSql });
	return (
		<SqlEditorPage
			key={JSON.stringify([session.user.id, connectionId])}
			userId={session.user.id}
			connectionId={connectionId}
			initialStatement={
				chatSql?.connectionId === connectionId ? chatSql : undefined
			}
		/>
	);
}
