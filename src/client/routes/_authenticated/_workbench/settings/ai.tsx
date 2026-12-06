import { createFileRoute } from "@tanstack/react-router";
import { AccountSettings } from "../../../../features/account/index.ts";
import { AiSettingsPage } from "../../../../features/llm/index.ts";

export const Route = createFileRoute("/_authenticated/_workbench/settings/ai")({
	component: AiSettings,
});

function AiSettings() {
	const { session } = Route.useRouteContext();
	return (
		<AiSettingsPage userId={session.user.id}>
			<AccountSettings email={session.user.email} />
		</AiSettingsPage>
	);
}
