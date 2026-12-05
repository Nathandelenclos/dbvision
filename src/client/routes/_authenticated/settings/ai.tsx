import { createFileRoute } from "@tanstack/react-router";
import { AiSettingsPage } from "../../../features/llm/index.ts";

export const Route = createFileRoute("/_authenticated/settings/ai")({
	component: AiSettings,
});

function AiSettings() {
	const { session } = Route.useRouteContext();
	return <AiSettingsPage userId={session.user.id} />;
}
