import { useQueryClient } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { AuthCard } from "../auth/AuthCard.tsx";
import { authClient, sessionQuery, signUpOpenQuery } from "../auth/client.ts";
import { type NewAccount, SignUpForm } from "../auth/SignUpForm.tsx";

export const Route = createFileRoute("/signup")({
	// Once sign-up is closed, the page does not exist for visitors.
	beforeLoad: async ({ context }) => {
		if (!(await context.queryClient.ensureQueryData(signUpOpenQuery))) {
			throw redirect({ to: "/login" });
		}
	},
	component: SignUp,
});

function SignUp() {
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
			footer={
				<p>
					Already have an account?{" "}
					<Link to="/login" className="underline underline-offset-4">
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
