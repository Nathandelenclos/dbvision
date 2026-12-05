import { createFileRoute } from "@tanstack/react-router";
import { SqlEditorPage } from "../../features/sql-editor/index.ts";

export const Route = createFileRoute(
	"/_authenticated/connections_/$connectionId/sql",
)({
	component: Sql,
});

function Sql() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	return <SqlEditorPage userId={session.user.id} connectionId={connectionId} />;
}
