import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "../../../features/connections/index.ts";

export const Route = createFileRoute("/_authenticated/_workbench/")({
	component: Home,
});

function Home() {
	const { session } = Route.useRouteContext();
	return (
		<HomePage
			key={session.user.id}
			userId={session.user.id}
			email={session.user.email}
		/>
	);
}
