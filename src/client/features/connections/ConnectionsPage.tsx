import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { DataModeBadge } from "../../ai/DataModeBadge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { deleteConnection, listConnections } from "./api.ts";

export function ConnectionsPage({ userId }: { userId: string }) {
	const queryClient = useQueryClient();
	const queryKey = ["connections", userId];
	const connections = useQuery({
		queryKey,
		queryFn: ({ signal }) => listConnections(signal),
	});
	const [confirmId, setConfirmId] = useState<string>();
	const deletion = useMutation({
		mutationFn: deleteConnection,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey });
			setConfirmId(undefined);
		},
	});

	return (
		<main className="mx-auto grid max-w-2xl gap-4 p-6">
			<header className="flex flex-wrap items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold">Connections</h1>
				<Button asChild>
					<a href="/connections/new">New connection</a>
				</Button>
			</header>
			{connections.isPending && <p role="status">Loading connections…</p>}
			{connections.isError && (
				<p role="alert" className="text-sm text-destructive">
					Could not load connections.
				</p>
			)}
			{connections.isSuccess && connections.data.length === 0 && (
				<p className="text-muted-foreground">No connections yet.</p>
			)}
			{connections.isSuccess && connections.data.length > 0 && (
				<ul className="divide-y rounded-lg border">
					{connections.data.map((connection) => {
						const { id, name, engine, host, file, aiDataMode } = connection;
						const confirming = confirmId === id;
						return (
							<li
								className="flex flex-wrap items-center justify-between gap-3 p-4"
								key={id}
								onBlur={(event) => {
									// Focus left the row: disarm the confirmation.
									if (
										confirming &&
										!event.currentTarget.contains(event.relatedTarget)
									)
										setConfirmId(undefined);
								}}
							>
								<div className="min-w-0 wrap-anywhere">
									<h2 className="font-medium">
										<Link
											to="/connections/$connectionId"
											params={{ connectionId: id }}
											className="underline underline-offset-4"
										>
											{name}
										</Link>
									</h2>
									<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
										<span>{engine}</span>
										<span>{file ?? host}</span>
										<DataModeBadge mode={aiDataMode} />
									</p>
								</div>
								<div className="flex flex-wrap gap-2">
									<Button asChild variant="outline">
										<a
											href={`/connections/${encodeURIComponent(id)}/edit`}
											aria-label={`Edit ${name}`}
										>
											Edit
										</a>
									</Button>
									<span role="status" className="sr-only">
										{confirming && `Confirm to delete ${name}.`}
									</span>
									<Button
										type="button"
										variant={confirming ? "destructive" : "outline"}
										aria-label={
											confirming ? `Confirm delete ${name}` : `Delete ${name}`
										}
										disabled={deletion.isPending}
										onClick={() => {
											if (confirming) deletion.mutate(id);
											else {
												deletion.reset();
												setConfirmId(id);
											}
										}}
									>
										{confirming ? "Confirm delete" : "Delete"}
									</Button>
									{confirming && (
										<Button
											type="button"
											variant="outline"
											disabled={deletion.isPending}
											onClick={() => {
												deletion.reset();
												setConfirmId(undefined);
											}}
										>
											Cancel
										</Button>
									)}
								</div>
							</li>
						);
					})}
				</ul>
			)}
			{deletion.isError && (
				<p role="alert" className="text-sm text-destructive">
					Could not delete the connection.
				</p>
			)}
		</main>
	);
}
