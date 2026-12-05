import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ConnectionWorkspace } from "../../features/structure/index.ts";

export const Route = createFileRoute(
	"/_authenticated/connections_/$connectionId",
)({
	component: Workspace,
});

function Workspace() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const userId = session.user.id;
	return (
		<ConnectionWorkspace
			key={JSON.stringify([userId, connectionId])}
			userId={userId}
			connectionId={connectionId}
		>
			<Outlet />
		</ConnectionWorkspace>
	);
}
