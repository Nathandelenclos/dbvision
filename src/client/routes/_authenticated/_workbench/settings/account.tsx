import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "../../../../components/ui/button.tsx";
import { AccountSettings } from "../../../../features/account/index.ts";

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
			backLink={
				<Button asChild variant="ghost" className="max-sm:min-h-11">
					<Link to="/">Back to home</Link>
				</Button>
			}
		/>
	);
}
