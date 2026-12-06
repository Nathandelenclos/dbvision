import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "../../../features/chat/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/chat",
)({
	component: Chat,
});

function Chat() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	return (
		<ChatPage
			key={JSON.stringify([session.user.id, connectionId])}
			userId={session.user.id}
			connectionId={connectionId}
		/>
	);
}
