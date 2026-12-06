import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { connectionQuery, listEngines } from "./api.ts";
import { ConnectionForm } from "./ConnectionForm.tsx";

/** The connection form with its own loading and error states. New and edit share it. */
export function ConnectionFormPanel({
	userId,
	connectionId,
	onSaved,
}: {
	userId: string;
	connectionId?: string;
	onSaved?: () => void | Promise<void>;
}) {
	const queryClient = useQueryClient();
	const connection = useQuery(connectionQuery(userId, connectionId));
	const engines = useQuery({
		queryKey: ["engines", userId],
		queryFn: ({ signal }) => listEngines(signal),
	});
	const [firstEngine, ...otherEngines] = engines.data ?? [];
	const pending = engines.isPending || (!!connectionId && connection.isPending);
	const error = connection.error ?? engines.error;

	if (error) {
		return (
			<p role="alert" className="text-destructive">
				{connection.error
					? "Could not load the connection."
					: "Could not load database engines."}
			</p>
		);
	}
	if (pending) {
		return (
			<div role="status" className="grid gap-4">
				<span className="sr-only">Loading connection form…</span>
				<Skeleton className="h-7" />
				<Skeleton className="h-7" />
				<Skeleton className="h-7" />
			</div>
		);
	}
	if (!firstEngine) {
		return <p role="status">No database drivers are available.</p>;
	}
	return (
		<ConnectionForm
			key={`${userId}:${connectionId ?? ""}`}
			engines={[firstEngine, ...otherEngines]}
			connection={connection.data}
			onSaved={async () => {
				await queryClient.invalidateQueries({
					queryKey: ["connections", userId],
					exact: true,
				});
				toast.success("Connection saved");
				await onSaved?.();
			}}
		/>
	);
}
