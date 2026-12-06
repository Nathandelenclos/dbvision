import { createFileRoute, useRouter } from "@tanstack/react-router";
import { z } from "zod";
import { ChatPage } from "../../../features/chat/index.ts";

const search = z.object({
	conversation: z.string().min(1).max(200).optional().catch(undefined),
});

export const Route = createFileRoute(
	"/_authenticated/_workbench/connections_/$connectionId/chat",
)({
	validateSearch: (value) => search.parse(value),
	component: Chat,
});

function Chat() {
	const { session } = Route.useRouteContext();
	const { connectionId } = Route.useParams();
	const { conversation } = Route.useSearch();
	const { pathname } = Route.useMatch();
	const navigate = Route.useNavigate();
	const router = useRouter();
	return (
		<ChatPage
			key={JSON.stringify([session.user.id, connectionId])}
			userId={session.user.id}
			connectionId={connectionId}
			conversationId={conversation}
			onConversationChange={(id, { replace, ifCurrent }) => {
				const latest = router.latestLocation;
				if (
					ifCurrent &&
					(latest.pathname !== pathname ||
						latest.search.conversation !== ifCurrent)
				) {
					return;
				}
				void navigate({ search: id ? { conversation: id } : {}, replace });
			}}
		/>
	);
}
