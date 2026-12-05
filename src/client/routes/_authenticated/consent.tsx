import { createFileRoute } from "@tanstack/react-router";
import { ConsentPage, useConsent } from "../../features/auth/index.ts";

export const Route = createFileRoute("/_authenticated/consent")({
	component: Consent,
});

function Consent() {
	const { session } = Route.useRouteContext();
	// Better Auth signs repeated query parameters, which Router serializes as JSON arrays.
	const consent = useConsent(window.location.search, session.user.id);
	return <ConsentPage {...consent} />;
}
