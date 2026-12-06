import { createFileRoute, useLocation } from "@tanstack/react-router";
import { ConsentPage, useConsent } from "../../features/auth/index.ts";
import { UnavailableInDemo, useDemoMode } from "../../features/demo/index.ts";

export const Route = createFileRoute("/_authenticated/consent")({
	component: Consent,
});

function Consent() {
	const { session } = Route.useRouteContext();
	const demo = useDemoMode();
	const searchKey = useLocation({ select: ({ searchStr }) => searchStr });
	// A demo registers no MCP client, so no client can ask for consent.
	if (demo) return <UnavailableInDemo feature="mcp" />;
	// Better Auth signs repeated query parameters, which Router serializes as JSON arrays.
	return (
		<ConsentRequest
			key={JSON.stringify([session.user.id, searchKey])}
			search={window.location.search}
			userId={session.user.id}
		/>
	);
}

function ConsentRequest({
	search,
	userId,
}: {
	search: string;
	userId: string;
}) {
	const consent = useConsent(search, userId);
	return <ConsentPage {...consent} />;
}
