import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { AuthCard } from "./AuthCard.tsx";
import { authClient, sessionQuery, signUpOpenQuery } from "./client.ts";
import { type NewAccount, SignUpForm } from "./SignUpForm.tsx";

export function SignUpPage() {
	const queryClient = useQueryClient();
	const router = useRouter();

	async function signUp(account: NewAccount) {
		const { error } = await authClient.signUp.email(account);
		if (error) return signUpProblem(error.status);
		queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
		queryClient.removeQueries({ queryKey: signUpOpenQuery.queryKey });
		await router.navigate({ to: "/" });
	}

	return (
		<AuthCard
			title="Create your DBVision account"
			description="Self-hosted database explorer with built-in AI and MCP. The first account becomes the instance owner."
			footer={
				<p>
					Already have an account?{" "}
					<Link
						to="/login"
						className="text-link underline underline-offset-4 hover:text-link/80"
					>
						Sign in
					</Link>
				</p>
			}
		>
			<SignUpForm onSignUp={signUp} />
		</AuthCard>
	);
}

function signUpProblem(status: number) {
	if (status === 403) {
		return "Sign-up is closed on this instance. Ask an administrator for an account.";
	}
	if (status === 422)
		return "An account already uses this email. Sign in instead.";
	return "Sign-up failed. Try again in a moment.";
}
