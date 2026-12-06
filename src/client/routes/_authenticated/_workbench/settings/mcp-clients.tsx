import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../../../../components/ui/button.tsx";
import {
	McpClientsPage,
	useMcpClients,
} from "../../../../features/mcp-clients/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/settings/mcp-clients",
)({
	component: McpClients,
});

function McpClients() {
	const { session } = Route.useRouteContext();
	const clients = useMcpClients(session.user.id);
	return (
		<McpClientsPage
			{...clients}
			backLink={
				<Button asChild variant="ghost" className="max-sm:min-h-11">
					<Link to="/">Back to home</Link>
				</Button>
			}
		/>
	);
}
