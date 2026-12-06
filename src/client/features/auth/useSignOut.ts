import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { clearUserTabs } from "../../lib/workbench-storage.ts";
import { authClient, sessionQuery } from "./client.ts";

export function useSignOut(userId: string) {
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
		clearUserTabs(userId);
		queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
		await router.navigate({ to: "/login" });
	}

	return { signOut, problem };
}
