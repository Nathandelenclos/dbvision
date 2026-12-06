import { useQuery } from "@tanstack/react-query";
import { DatabaseIcon } from "lucide-react";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { useDemoMode } from "../demo/index.ts";
import { connectionsQuery } from "./api.ts";
import { DataModeBadge } from "./DataModeBadge.tsx";
import { describeConnection } from "./target.ts";

/** Which connection is open and what the AI can see of it. Shown on every connection view. */
export function ConnectionStatus({
	userId,
	connectionId,
}: {
	userId: string;
	connectionId: string;
}) {
	const connections = useQuery(connectionsQuery(userId));
	const demo = useDemoMode();
	const connection = connections.data?.find(({ id }) => id === connectionId);
	if (connections.isPending) return <Skeleton className="h-3 w-40" />;
	if (!connection) return null;
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
			<span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
				<DatabaseIcon aria-hidden="true" className="size-4 shrink-0" />
				<span className="truncate">{connection.name}</span>
			</span>
			<span className="min-w-0 truncate font-mono">
				{describeConnection(connection)}
			</span>
			{/* A demo has no AI, so what AI may see is moot. */}
			{!demo && <DataModeBadge mode={connection.aiDataMode} />}
		</div>
	);
}
