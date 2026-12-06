import { createFileRoute } from "@tanstack/react-router";
import { ConnectionFormPage } from "../../../features/connections/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/edit",
)({
	component: EditConnection,
});

function EditConnection() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const navigate = Route.useNavigate();
	return (
		<ConnectionFormPage
			connectionId={connectionId}
			userId={session.user.id}
			onSaved={() => navigate({ to: "/connections" })}
		/>
	);
}
