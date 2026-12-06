import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { TableData, validateRowSearch } from "../../../features/rows/index.ts";
import {
	TableDetailStatus,
	tableQuery,
} from "../../../features/structure/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/tables/$schema/$table/data",
)({
	validateSearch: validateRowSearch,
	component: DataTab,
});

function DataTab() {
	const { session } = Route.useRouteContext();
	const params = Route.useParams();
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const userId = session.user.id;
	const { connectionId, schema, table } = params;
	const detail = useQuery(tableQuery(userId, connectionId, schema, table));
	return detail.isSuccess ? (
		<TableData
			key={JSON.stringify([userId, connectionId, schema, table])}
			{...params}
			userId={userId}
			detail={detail.data}
			search={search}
			onSearchChange={(next) => {
				void navigate({ search: next });
			}}
		/>
	) : (
		<TableDetailStatus pending={detail.isPending} error={detail.error} />
	);
}
