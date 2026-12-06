import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";
import { ConnectionWorkspace } from "../../../features/structure/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId",
)({
	component: Workspace,
});

function Workspace() {
	const edit = useMatch({
		from: "/_authenticated/_workbench/connections_/$connectionId/edit",
		shouldThrow: false,
	});
	if (edit) return <Outlet />;
	return (
		<ConnectionWorkspace>
			<Outlet />
		</ConnectionWorkspace>
	);
}
