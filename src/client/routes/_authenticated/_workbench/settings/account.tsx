import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../../../../components/ui/button.tsx";
import { AccountSettings } from "../../../../features/account/index.ts";
import { useDemoMode } from "../../../../features/demo/index.ts";

export const Route = createFileRoute(
	"/_authenticated/_workbench/settings/account",
)({
	component: Account,
});

function Account() {
	const { session } = Route.useRouteContext();
	return (
		<AccountSettings
			email={session.user.email}
			demo={useDemoMode()}
			backLink={
				<Button asChild variant="ghost" className="min-h-11 md:min-h-0">
					<Link to="/">Back to home</Link>
				</Button>
			}
		/>
	);
}
