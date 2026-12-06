import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createRouter,
	type RouterHistory,
	RouterProvider,
} from "@tanstack/react-router";
import { useLayoutEffect } from "react";
import { Toaster } from "./components/ui/sonner.tsx";
import { useTheme } from "./lib/theme.ts";
import { routeTree } from "./routeTree.gen.ts";

export function createAppRouter(
	queryClient: QueryClient,
	history?: RouterHistory,
) {
	return createRouter({
		routeTree,
		context: { queryClient },
		history,
		defaultPendingComponent: () => (
			<p className="p-6 text-muted-foreground">Loading…</p>
		),
	});
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof createAppRouter>;
	}
}

export function App({
	queryClient,
	router,
}: {
	queryClient: QueryClient;
	router: ReturnType<typeof createAppRouter>;
}) {
	const { theme } = useTheme();
	useLayoutEffect(() => {
		document.documentElement.classList.toggle("dark", theme === "dark");
	}, [theme]);

	return (
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
			<Toaster theme={theme} />
		</QueryClientProvider>
	);
}
