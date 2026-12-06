import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { DatabaseIcon, EllipsisIcon, PlusIcon } from "lucide-react";
import { type RefObject, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { ConfirmDialog } from "../../components/ui/confirm-dialog.tsx";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { clearConnectionTabs } from "../../lib/workbench-storage.ts";
import { demoFeatureText, useDemoMode } from "../demo/index.ts";
import { connectionsQuery, deleteConnection } from "./api.ts";
import { DataModeBadge } from "./DataModeBadge.tsx";
import { EngineIcon } from "./EngineIcon.tsx";
import type { SavedConnection } from "./form-settings.ts";
import { describeTarget, engineLabel } from "./target.ts";

export function ConnectionList({
	userId,
	pageHeading,
}: {
	userId: string;
	pageHeading: RefObject<HTMLHeadingElement | null>;
}) {
	const queryClient = useQueryClient();
	const connections = useQuery(connectionsQuery(userId));
	const demo = useDemoMode();
	const [deleting, setDeleting] = useState<SavedConnection>();
	const triggers = useRef(new Map<string, HTMLButtonElement>());
	const confirmed = useRef(false);
	const deletion = useMutation({
		mutationFn: (connection: SavedConnection) =>
			deleteConnection(connection.id),
		onSuccess: async (_, connection) => {
			clearConnectionTabs(userId, connection.id);
			await queryClient.invalidateQueries({
				queryKey: connectionsQuery(userId).queryKey,
			});
			toast.success(`Deleted ${connection.name}`);
		},
		onError: (_, connection) => {
			toast.error(`Could not delete ${connection.name}. Try again.`);
		},
	});

	function changeDialog(open: boolean) {
		if (open || !deleting) return;
		const { id } = deleting;
		const returnToRow = !confirmed.current;
		confirmed.current = false;
		setDeleting(undefined);
		// The confirmed row can disappear when the list refreshes.
		setTimeout(() => {
			const trigger = returnToRow ? triggers.current.get(id) : undefined;
			(trigger ?? pageHeading.current)?.focus();
		});
	}

	if (connections.isPending) {
		return (
			<div role="status" className="grid gap-px rounded-md border">
				<span className="sr-only">Loading connections…</span>
				{[0, 1, 2].map((row) => (
					<div key={row} className="flex items-center gap-3 p-3">
						<Skeleton className="size-8" />
						<div className="grid flex-1 gap-1.5">
							<Skeleton className="h-3 w-1/3" />
							<Skeleton className="h-3 w-2/3" />
						</div>
					</div>
				))}
			</div>
		);
	}
	if (connections.isError) {
		return (
			<p role="alert" className="text-destructive">
				Could not load connections.
			</p>
		);
	}
	if (connections.data.length === 0) {
		return (
			<div className="grid justify-items-center gap-3 rounded-md border border-dashed p-8 text-center">
				<DatabaseIcon
					aria-hidden="true"
					className="size-8 text-muted-foreground"
				/>
				<div className="grid gap-1">
					<p className="text-reading font-semibold">No connections yet.</p>
					<p className="max-w-prose text-reading text-muted-foreground">
						Connect a database to explore its schema, data and SQL. A read-only
						role is enough.
					</p>
				</div>
				{!demo && (
					<Button asChild className="max-md:min-h-11">
						<Link to="/connections/new">
							<PlusIcon aria-hidden="true" />
							New connection
						</Link>
					</Button>
				)}
			</div>
		);
	}
	return (
		<>
			{demo && (
				<p className="text-ui-sm text-muted-foreground">
					{demoFeatureText["connection-management"].reason}
				</p>
			)}
			<ul className="divide-y rounded-md border bg-card">
				{connections.data.map((connection) => {
					const { id, name, engine, aiDataMode } = connection;
					return (
						<li
							key={id}
							className="relative flex flex-wrap items-center gap-3 p-3 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-ring hover:bg-accent"
						>
							<EngineIcon engine={engine} />
							<div className="min-w-0 flex-1 basis-48">
								<Link
									to="/connections/$connectionId"
									params={{ connectionId: id }}
									className="block truncate font-semibold after:absolute after:inset-0 focus-visible:outline-none"
								>
									{name}
								</Link>
								<p className="flex flex-wrap gap-x-2 font-mono text-ui-sm text-muted-foreground">
									<span>{engineLabel(engine)}</span>
									<span className="min-w-0 wrap-anywhere">
										{describeTarget(connection)}
									</span>
								</p>
							</div>
							{/* A demo has no AI, so what AI may see is moot. */}
							{!demo && <DataModeBadge mode={aiDataMode} />}
							{!demo && (
								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<Button
											ref={(element) => {
												if (element) triggers.current.set(id, element);
												else triggers.current.delete(id);
											}}
											type="button"
											variant="ghost"
											size="icon-sm"
											aria-label={`Actions for ${name}`}
											className="relative size-11 md:size-8"
										>
											<EllipsisIcon aria-hidden="true" />
										</Button>
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end">
										<DropdownMenuItem asChild className="max-md:min-h-11">
											<Link
												to="/connections/$connectionId/edit"
												params={{ connectionId: id }}
											>
												Edit
											</Link>
										</DropdownMenuItem>
										<DropdownMenuItem
											variant="destructive"
											className="max-md:min-h-11"
											onSelect={() => {
												deletion.reset();
												setDeleting(connection);
											}}
										>
											Delete…
										</DropdownMenuItem>
									</DropdownMenuContent>
								</DropdownMenu>
							)}
						</li>
					);
				})}
			</ul>
			<ConfirmDialog
				open={!!deleting}
				onOpenChange={changeDialog}
				title={`Delete ${deleting?.name ?? "connection"}?`}
				description="The saved settings and open tabs for this connection are removed. The database itself is not touched."
				confirmLabel="Delete connection"
				onConfirm={() => {
					if (!deleting) return;
					confirmed.current = true;
					deletion.mutate(deleting);
				}}
			/>
		</>
	);
}
