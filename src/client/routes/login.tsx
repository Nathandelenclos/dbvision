import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { AuthCard } from "../auth/AuthCard.tsx";
import { authClient, sessionQuery, signUpOpenQuery } from "../auth/client.ts";
import { safeRedirect } from "../auth/redirect.ts";
import { type Credentials, SignInForm } from "../auth/SignInForm.tsx";

export const Route = createFileRoute("/login")({
	validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
		typeof search.redirect === "string" ? { redirect: search.redirect } : {},
	loader: ({ context }) => context.queryClient.ensureQueryData(signUpOpenQuery),
	component: SignIn,
});

function SignIn() {
	const signUpOpen = Route.useLoaderData();
	const { redirect } = Route.useSearch();
	const queryClient = useQueryClient();
	const router = useRouter();

	async function signIn(credentials: Credentials) {
		const { error } = await authClient.signIn.email(credentials);
		if (error) {
			return error.status === 401
				? "Wrong email or password."
				: "Sign-in failed. Try again in a moment.";
		}
		queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
		await router.navigate({ href: safeRedirect(redirect) });
	}

	return (
		<AuthCard
			title="Sign in to DBVision"
			footer={
				signUpOpen && (
					<p>
						No account yet?{" "}
						<Link to="/signup" className="underline underline-offset-4">
							Create one
						</Link>
					</p>
				)
			}
		>
			<SignInForm onSignIn={signIn} />
		</AuthCard>
	);
}
