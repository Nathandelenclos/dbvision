import { createFileRoute, redirect } from "@tanstack/react-router";
import { SignUpPage, signUpOpenQuery } from "../features/auth/index.ts";

export const Route = createFileRoute("/signup")({
	// Once sign-up is closed, the page does not exist for visitors.
	beforeLoad: async ({ context }) => {
		if (!(await context.queryClient.ensureQueryData(signUpOpenQuery))) {
			throw redirect({ to: "/login" });
		}
	},
	component: SignUpPage,
});
