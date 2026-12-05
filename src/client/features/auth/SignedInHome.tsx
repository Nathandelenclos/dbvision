import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { authClient, sessionQuery } from "./client.ts";

export function SignedInHome({ email }: { email: string }) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [problem, setProblem] = useState<string>();

	async function signOut() {
		const failed = await authClient.signOut().then(
			({ error }) => error !== null,
			() => true,
		);
		if (failed) {
			setProblem("Sign-out failed. Try again in a moment.");
			return;
		}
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
			{problem && (
				<p role="alert" className="text-sm text-destructive">
					{problem}
				</p>
			)}
			<p>Explore any database: schema, data and SQL.</p>
			<Button asChild className="justify-self-start">
				<Link to="/connections">Connections</Link>
			</Button>
			<Button asChild variant="outline" className="justify-self-start">
				<Link to="/settings/ai">AI settings</Link>
			</Button>
			<Button asChild variant="outline" className="justify-self-start">
				<Link to="/settings/mcp-clients">MCP clients</Link>
			</Button>
			<p className="text-sm text-muted-foreground">Signed in as {email}</p>
		</main>
	);
}
