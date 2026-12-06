import { Link } from "@tanstack/react-router";
import { FolderOpenIcon } from "lucide-react";
import { ConnectionSwitcher } from "../connections/index.ts";
import { StructureTree } from "../structure/index.ts";

export function ExplorerPanel({
	userId,
	connectionId,
}: {
	userId: string;
	connectionId?: string;
}) {
	return (
		<aside aria-label="Explorer" className="grid gap-3 p-3">
			{connectionId ? (
				<>
					<ConnectionSwitcher
						key={JSON.stringify([userId, connectionId])}
						userId={userId}
						connectionId={connectionId}
					/>
					<StructureTree
						key={JSON.stringify([userId, connectionId])}
						userId={userId}
						connectionId={connectionId}
					/>
				</>
			) : (
				<div className="flex items-start gap-2 text-muted-foreground">
					<FolderOpenIcon
						aria-hidden="true"
						className="mt-0.5 size-4 shrink-0"
					/>
					<p>
						<Link
							to="/connections"
							className="font-semibold text-link underline underline-offset-2"
						>
							Open a connection
						</Link>{" "}
						to explore its structure.
					</p>
				</div>
			)}
		</aside>
	);
}
