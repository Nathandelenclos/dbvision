import type { QueryClient } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	Outlet,
	useRouter,
} from "@tanstack/react-router";
import { Button } from "../components/ui/button.tsx";

export type RouterContext = { queryClient: QueryClient };

export const Route = createRootRouteWithContext<RouterContext>()({
	component: Outlet,
	// Catches any route error, so a failure never leaves a blank page.
	errorComponent: PageError,
});

function PageError() {
	const router = useRouter();

	return (
		<main role="alert" className="mx-auto grid max-w-md gap-4 p-6">
			<h1 className="text-xl font-semibold">Something went wrong</h1>
			<p className="text-muted-foreground">
				DBVision could not load this page. Check that the server is running,
				then try again.
			</p>
			<Button
				className="justify-self-start"
				onClick={() => router.invalidate()}
			>
				Try again
			</Button>
		</main>
	);
}
