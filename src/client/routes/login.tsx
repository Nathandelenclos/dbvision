import { createFileRoute } from "@tanstack/react-router";
import { SignInPage } from "../features/auth/index.ts";

export const Route = createFileRoute("/login")({
	validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
		typeof search.redirect === "string" ? { redirect: search.redirect } : {},
	component: Login,
});

function Login() {
	const { redirect } = Route.useSearch();
	return <SignInPage redirect={redirect} />;
}
