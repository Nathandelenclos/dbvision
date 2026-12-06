import { createFileRoute } from "@tanstack/react-router";
import { TableDetailPage } from "../../../features/structure/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/tables/$schema/$table/",
)({
	component: TableDetail,
});

function TableDetail() {
	const { session } = Route.useRouteContext();
	const params = Route.useParams();
	return <TableDetailPage userId={session.user.id} {...params} />;
}
