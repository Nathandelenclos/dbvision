import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../../components/ui/button.tsx";
import { SignedInHome } from "../../features/auth/index.ts";

export const Route = createFileRoute("/_authenticated/")({
	component: Home,
});

function Home() {
	const { session } = Route.useRouteContext();
	return (
		<>
			<SignedInHome email={session.user.email} />
			<nav aria-label="MCP settings" className="mx-auto max-w-2xl px-6 pb-6">
				<Button asChild variant="outline">
					<Link to="/settings/mcp-clients">MCP clients</Link>
				</Button>
			</nav>
		</>
	);
}
