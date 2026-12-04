import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { authClient, sessionQuery } from "../../auth/client.ts";
import { Button } from "../../components/ui/button.tsx";

export const Route = createFileRoute("/_authenticated/")({
	component: Home,
});

function Home() {
	const { session } = Route.useRouteContext();
	const queryClient = useQueryClient();
	const router = useRouter();

	async function signOut() {
		await authClient.signOut();
		queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
		await router.navigate({ to: "/login" });
	}

	return (
		<main className="mx-auto grid max-w-2xl gap-4 p-6">
			<header className="flex items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold">DBVision</h1>
				<Button variant="outline" onClick={signOut}>
					Sign out
				</Button>
			</header>
			<p>Explore any database: schema, data and SQL.</p>
			<p className="text-sm text-muted-foreground">
				Signed in as {session.user.email}
			</p>
		</main>
	);
}
