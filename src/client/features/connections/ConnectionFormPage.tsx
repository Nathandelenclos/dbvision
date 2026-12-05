import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/ui/button.tsx";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { getConnection, listEngines } from "./api.ts";
import { ConnectionForm } from "./ConnectionForm.tsx";

export function ConnectionFormPage({
	userId,
	connectionId,
	onSaved,
}: {
	userId: string;
	connectionId?: string;
	onSaved: () => void | Promise<void>;
}) {
	const queryClient = useQueryClient();
	const connection = useQuery({
		queryKey: ["connection", userId, connectionId],
		gcTime: 0,
		queryFn: ({ signal }) => getConnection(connectionId ?? "", signal),
		enabled: !!connectionId,
	});
	const engines = useQuery({
		queryKey: ["engines", userId],
		queryFn: ({ signal }) => listEngines(signal),
	});
	const [firstEngine, ...otherEngines] = engines.data ?? [];
	const pending = engines.isPending || (!!connectionId && connection.isPending);
	const error = connection.error ?? engines.error;
	const title = connectionId ? "Edit connection" : "New connection";
	return (
		<main className="mx-auto grid max-w-2xl gap-4 p-6">
			<header className="flex flex-wrap items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold">{title}</h1>
				<Button asChild variant="outline">
					<a href="/connections">Cancel</a>
				</Button>
			</header>
			{pending && !error && <p role="status">Loading connection form…</p>}
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{connection.error
						? "Could not load the connection."
						: "Could not load database engines."}
				</p>
			)}
			{!pending &&
				!error &&
				(firstEngine ? (
					<Card>
						<CardContent>
							<ConnectionForm
								key={`${userId}:${connectionId ?? ""}`}
								engines={[firstEngine, ...otherEngines]}
								connection={connection.data}
								onSaved={async () => {
									await queryClient.invalidateQueries({
										queryKey: ["connections", userId],
										exact: true,
									});
									await onSaved();
								}}
							/>
						</CardContent>
					</Card>
				) : (
					<p role="status">No database drivers are available.</p>
				))}
		</main>
	);
}
