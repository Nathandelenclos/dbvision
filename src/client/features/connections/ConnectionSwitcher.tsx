import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckIcon, ChevronsUpDownIcon, PlusIcon } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { useDemoMode } from "../demo/index.ts";
import { connectionsQuery } from "./api.ts";

/** Changes the open connection without going back to the list. */
export function ConnectionSwitcher({
	userId,
	connectionId,
}: {
	userId: string;
	connectionId: string;
}) {
	const connections = useQuery(connectionsQuery(userId));
	const demo = useDemoMode();
	if (connections.isPending) return <Skeleton className="h-7" />;
	const list = connections.data ?? [];
	const current = list.find(({ id }) => id === connectionId);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					variant="outline"
					className="w-full min-w-0 justify-between max-md:min-h-11"
					aria-label={
						current ? `${current.name}, switch connection` : "Switch connection"
					}
				>
					<span className="truncate">
						{current?.name ?? "Switch connection"}
					</span>
					<ChevronsUpDownIcon
						aria-hidden="true"
						className="text-muted-foreground"
					/>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="min-w-56">
				<DropdownMenuLabel>Connections</DropdownMenuLabel>
				{list.map(({ id, name }) => (
					<DropdownMenuItem asChild key={id} className="max-md:min-h-11">
						<Link
							to="/connections/$connectionId"
							params={{ connectionId: id }}
							aria-current={id === connectionId ? "true" : undefined}
						>
							<span className="min-w-0 flex-1 truncate">{name}</span>
							{id === connectionId && (
								<CheckIcon aria-hidden="true" className="ml-auto" />
							)}
						</Link>
					</DropdownMenuItem>
				))}
				<DropdownMenuSeparator />
				<DropdownMenuItem asChild className="max-md:min-h-11">
					<Link to="/connections">All connections</Link>
				</DropdownMenuItem>
				{!demo && (
					<DropdownMenuItem asChild className="max-md:min-h-11">
						<Link to="/connections/new">
							<PlusIcon aria-hidden="true" />
							New connection
						</Link>
					</DropdownMenuItem>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
