import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { clearUserTabs } from "../../lib/workbench-storage.ts";
import { authClient, type Session, sessionQuery } from "./client.ts";

export function useSignOut() {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [problem, setProblem] = useState<string>();

	async function signOut() {
		setProblem(undefined);
		const failed = await authClient.signOut().then(
			({ error }) => error !== null,
			() => true,
		);
		if (failed) {
			setProblem("Sign-out failed. Try again in a moment.");
			return;
		}
		const session = queryClient.getQueryData<Session | null>(
			sessionQuery.queryKey,
		);
		// The next person on this browser must not inherit the open tabs.
		if (session) clearUserTabs(session.user.id);
		queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
		await router.navigate({ to: "/login" });
	}

	return { signOut, problem };
}
