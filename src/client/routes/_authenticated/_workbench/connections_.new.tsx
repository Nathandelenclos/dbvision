import { createFileRoute } from "@tanstack/react-router";
import { ConnectionFormPage } from "../../../features/connections/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/new",
)({
	component: NewConnection,
});

function NewConnection() {
	const { session } = Route.useRouteContext();
	const navigate = Route.useNavigate();
	return (
		<ConnectionFormPage
			userId={session.user.id}
			onSaved={() => navigate({ to: "/connections" })}
		/>
	);
}
