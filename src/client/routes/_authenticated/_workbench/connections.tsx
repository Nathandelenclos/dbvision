import { createFileRoute } from "@tanstack/react-router";
import { ConnectionsPage } from "../../../features/connections/index.ts";

export const Route = createFileRoute("/_authenticated/_workbench/connections")({
	component: Connections,
});

function Connections() {
	const { session } = Route.useRouteContext();
	const userId = session.user.id;
	return <ConnectionsPage key={userId} userId={userId} />;
}
