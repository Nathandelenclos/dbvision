import {
	createFileRoute,
	Outlet,
	useChildMatches,
	useMatch,
} from "@tanstack/react-router";
import { ConnectionWorkspace } from "../../../features/structure/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId",
)({
	component: Workspace,
});

function Workspace() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const overview = useChildMatches({
		select: (matches) => matches.length === 0,
	});
	const edit = useMatch({
		from: "/_authenticated/_workbench/connections_/$connectionId/edit",
		shouldThrow: false,
	});
	const table = useMatch({
		from: "/_authenticated/_workbench/connections_/$connectionId/tables/$schema/$table",
		shouldThrow: false,
	});
	const diagram = useMatch({
		from: "/_authenticated/_workbench/connections_/$connectionId/diagram",
		shouldThrow: false,
	});
	const chat = useMatch({
		from: "/_authenticated/_workbench/connections_/$connectionId/chat",
		shouldThrow: false,
	});
	if (edit) return <Outlet />;
	return (
		// One landmark for the overview and the child pages, so it survives navigation.
		<main
			className={
				diagram || chat
					? "flex h-full flex-col"
					: `mx-auto max-w-screen-2xl p-3 md:p-6${table ? " flex h-full flex-col" : ""}`
			}
		>
			{overview ? (
				<ConnectionWorkspace
					userId={session.user.id}
					connectionId={connectionId}
				/>
			) : (
				<>
					{!table && !diagram && !chat && (
						<h1 className="mb-5 text-page-title font-semibold">
							Connection workspace
						</h1>
					)}
					<Outlet />
				</>
			)}
		</main>
	);
}
