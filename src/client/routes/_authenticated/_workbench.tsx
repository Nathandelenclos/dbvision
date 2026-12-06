import { createFileRoute } from "@tanstack/react-router";
import { WorkbenchShell } from "../../features/workbench/index.ts";

export const Route = createFileRoute("/_authenticated/_workbench")({
	component: WorkbenchLayout,
});

function WorkbenchLayout() {
	const { session } = Route.useRouteContext();
	return (
		<WorkbenchShell
			key={session.user.id}
			userId={session.user.id}
			email={session.user.email}
		/>
	);
}
