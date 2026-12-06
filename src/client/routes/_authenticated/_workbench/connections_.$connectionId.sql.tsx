import { createFileRoute, redirect, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { SqlEditorPage } from "../../../features/sql-editor/index.ts";

declare module "@tanstack/react-router" {
	interface HistoryState {
		chatSql?: { connectionId: string; sql: string };
	}
}

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/sql",
)({
	validateSearch: (search): { tab?: string } => ({
		tab:
			typeof search.tab === "string" && search.tab
				? search.tab
				: typeof search.tab === "number" &&
						Number.isSafeInteger(search.tab) &&
						search.tab > 0
					? String(search.tab)
					: undefined,
	}),
	beforeLoad: ({ location, params, search }) => {
		const { chatSql } = location.state;
		if (!search.tab && chatSql?.connectionId === params.connectionId) {
			throw redirect({
				to: "/connections/$connectionId/sql",
				params,
				search: { tab: newQueryTabId() },
				state: location.state,
				replace: true,
			});
		}
	},
	component: Sql,
});

function newQueryTabId() {
	return Array.from(crypto.getRandomValues(new Uint32Array(2)), (value) =>
		value.toString(36),
	).join("-");
}

function Sql() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const { tab = "1" } = Route.useSearch();
	const navigate = Route.useNavigate();
	const chatSql = useLocation({ select: (location) => location.state.chatSql });
	const initialStatement =
		chatSql?.connectionId === connectionId ? chatSql : undefined;

	useEffect(() => {
		if (!initialStatement) return;
		void navigate({
			params: { connectionId },
			search: true,
			replace: true,
			state: (state) => ({ ...state, chatSql: undefined }),
		});
	}, [connectionId, initialStatement, navigate]);

	return (
		<SqlEditorPage
			key={JSON.stringify([session.user.id, connectionId, tab])}
			userId={session.user.id}
			connectionId={connectionId}
			tab={tab}
			initialStatement={initialStatement}
			openNewQuery={() =>
				void navigate({
					params: { connectionId },
					search: { tab: newQueryTabId() },
				})
			}
		/>
	);
}
