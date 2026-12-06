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
				<StructureTree
					key={JSON.stringify([userId, connectionId])}
					userId={userId}
					connectionId={connectionId}
				/>
			) : (
				<p className="text-muted-foreground">
					Open a connection to explore its structure.
				</p>
			)}
		</aside>
	);
}
