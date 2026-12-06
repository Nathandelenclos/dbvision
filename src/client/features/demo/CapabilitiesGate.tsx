import { type QueryClient, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import { capabilitiesQuery } from "./capabilities.ts";

export function CapabilitiesGate({
	queryClient,
	children,
}: {
	queryClient: QueryClient;
	children: ReactNode;
}) {
	const capabilities = useQuery(
		{ ...capabilitiesQuery, retryDelay: 500 },
		queryClient,
	);

	if (capabilities.isSuccess) return children;

	return (
		<main className="mx-auto grid max-w-md gap-4 p-6">
			{capabilities.isError ? (
				<>
					<p role="alert">Could not load DBVision. Try again.</p>
					<Button
						type="button"
						className="h-11 justify-self-start md:h-7"
						onClick={() => void capabilities.refetch()}
					>
						Try again
					</Button>
				</>
			) : (
				<p role="status">Loading DBVision…</p>
			)}
		</main>
	);
}
