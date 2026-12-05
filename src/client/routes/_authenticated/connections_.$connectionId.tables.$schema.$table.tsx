import { createFileRoute } from "@tanstack/react-router";
import { TableDetailPage } from "../../features/structure/index.ts";

export const Route = createFileRoute(
	"/_authenticated/connections_/$connectionId/tables/$schema/$table",
)({
	component: TableDetail,
});

function TableDetail() {
	const { session } = Route.useRouteContext();
	const params = Route.useParams();
	return (
		<TableDetailPage
			key={JSON.stringify(params)}
			userId={session.user.id}
			{...params}
		/>
	);
}
