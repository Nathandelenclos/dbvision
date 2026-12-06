import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { DemoBanner, useDemoMode } from "../demo/index.ts";
import { AuthCard } from "./AuthCard.tsx";
import { authClient, sessionQuery, signUpOpenQuery } from "./client.ts";
import { safeRedirect } from "./redirect.ts";
import { type Credentials, SignInForm } from "./SignInForm.tsx";

export function SignInPage({ redirect }: { redirect: string | undefined }) {
	const queryClient = useQueryClient();
	const router = useRouter();
	// A failed request leaves `data` undefined: the sign-up link stays hidden, sign-in keeps working.
	const { data: signUpOpen = false } = useQuery(signUpOpenQuery);
	const demo = useDemoMode();

	async function signIn(credentials: Credentials) {
		const { data, error } = await authClient.signIn.email(credentials);
		if (error) {
			// Better Auth checks the signed request before the password.
			if ("error" in error && error.error === "invalid_signature") {
				return "This authorization request expired. Start again from your MCP client.";
			}
			return error.status === 401
				? "Wrong email or password."
				: "Sign-in failed. Try again in a moment.";
		}
		queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
		// Better Auth follows the continuation returned for a signed authorization request.
		if (data.redirect && data.url) return;
		await router.navigate({ href: safeRedirect(redirect) });
	}

	return (
		<AuthCard
			title="Sign in to DBVision"
			banner={demo ? <DemoBanner /> : undefined}
			footer={<SignUpOffer open={signUpOpen} />}
		>
			<SignInForm onSignIn={signIn} />
		</AuthCard>
	);
}

/** Offers sign-up when it is open. */
function SignUpOffer({ open }: { open: boolean }) {
	if (!open) return null;
	return (
		<p>
			No account yet?{" "}
			<Link
				to="/signup"
				className="text-link underline underline-offset-4 hover:text-link/80"
			>
				Create one
			</Link>
		</p>
	);
}
