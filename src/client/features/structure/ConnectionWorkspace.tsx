import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { StructureTree } from "./StructureTree.tsx";

export function ConnectionWorkspace({
	userId,
	connectionId,
	children,
}: {
	userId: string;
	connectionId: string;
	children: ReactNode;
}) {
	return (
		<div className="mx-auto max-w-screen-2xl p-6">
			<header className="mb-5 grid gap-2">
				<Link
					to="/connections"
					className="w-fit text-sm underline underline-offset-4"
				>
					Connections
				</Link>
				<h1 className="text-2xl font-semibold">Connection workspace</h1>
				<nav aria-label="Connection views">
					<Link
						to="/connections/$connectionId/diagram"
						params={{ connectionId }}
						className="inline-block px-3 py-2 text-sm underline underline-offset-4 aria-[current=page]:font-semibold"
					>
						Diagram
					</Link>
					<Link
						to="/connections/$connectionId/sql"
						params={{ connectionId }}
						className="inline-block px-3 py-2 text-sm underline underline-offset-4 aria-[current=page]:font-semibold"
					>
						SQL
					</Link>
					<Link
						to="/connections/$connectionId/chat"
						params={{ connectionId }}
						className="inline-block px-3 py-2 text-sm underline underline-offset-4 aria-[current=page]:font-semibold"
					>
						Chat
					</Link>
				</nav>
			</header>
			<div className="grid gap-6 md:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
				<aside className="min-w-0 self-start rounded-lg border p-4 md:max-h-[calc(100dvh-8rem)] md:overflow-y-auto">
					<StructureTree userId={userId} connectionId={connectionId} />
				</aside>
				<main className="min-w-0">{children}</main>
			</div>
		</div>
	);
}
