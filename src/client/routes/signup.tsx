import { createFileRoute, redirect } from "@tanstack/react-router";
import { SignUpPage, signUpOpenQuery } from "../features/auth/index.ts";
import {
	capabilitiesQuery,
	UnavailableInDemo,
	useDemoMode,
} from "../features/demo/index.ts";

export const Route = createFileRoute("/signup")({
	beforeLoad: async ({ context }) => {
		const capabilities = context.queryClient.getQueryData(
			capabilitiesQuery.queryKey,
		);
		if (capabilities?.demoMode) return;
		if (!(await context.queryClient.ensureQueryData(signUpOpenQuery))) {
			throw redirect({ to: "/login" });
		}
	},
	component: SignUp,
});

function SignUp() {
	return useDemoMode() ? (
		<UnavailableInDemo feature="sign-up" />
	) : (
		<SignUpPage />
	);
}
