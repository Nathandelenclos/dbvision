import { createFileRoute } from "@tanstack/react-router";
import { SignedInHome } from "../../../features/auth/index.ts";

export const Route = createFileRoute("/_authenticated/_workbench/")({
	component: Home,
});

function Home() {
	const { session } = Route.useRouteContext();
	return <SignedInHome email={session.user.email} />;
}
