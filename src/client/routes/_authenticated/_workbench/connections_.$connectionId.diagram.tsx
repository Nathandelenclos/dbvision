import { createFileRoute } from "@tanstack/react-router";
import { DiagramPage } from "../../../features/diagram/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/diagram",
)({
	validateSearch: (search): { schema?: string } => ({
		schema: typeof search.schema === "string" ? search.schema : undefined,
	}),
	component: Diagram,
});

function Diagram() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const { schema } = Route.useSearch();
	const navigate = Route.useNavigate();
	return (
		<DiagramPage
			userId={session.user.id}
			connectionId={connectionId}
			schema={schema}
			onSchemaChange={(schema) => void navigate({ search: { schema } })}
		/>
	);
}
