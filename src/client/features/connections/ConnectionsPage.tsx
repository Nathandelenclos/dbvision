import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import { useDemoMode } from "../demo/index.ts";
import { connectionsQuery } from "./api.ts";
import { ConnectionList } from "./ConnectionList.tsx";

export function ConnectionsPage({ userId }: { userId: string }) {
	const heading = useRef<HTMLHeadingElement>(null);
	const connections = useQuery(connectionsQuery(userId));
	// An empty list carries its own action.
	const empty = connections.isSuccess && connections.data.length === 0;
	const demo = useDemoMode();

	return (
		<main className="mx-auto grid max-w-3xl gap-4 p-6">
			<header className="flex flex-wrap items-center justify-between gap-4">
				<h1
					ref={heading}
					tabIndex={-1}
					className="text-view-title font-semibold"
				>
					Connections
				</h1>
				{!empty && !demo && (
					<Button asChild className="max-md:min-h-11">
						<Link to="/connections/new">
							<PlusIcon aria-hidden="true" />
							New connection
						</Link>
					</Button>
				)}
			</header>
			<ConnectionList userId={userId} pageHeading={heading} />
		</main>
	);
}
