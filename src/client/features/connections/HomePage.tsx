import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import { useDemoMode } from "../demo/index.ts";
import { connectionsQuery } from "./api.ts";
import { ConnectionFormPanel } from "./ConnectionFormPanel.tsx";
import { ConnectionList } from "./ConnectionList.tsx";
import { SetupPanel } from "./SetupPanel.tsx";

/** The landing page: the first connection form on a new instance, the connections afterwards. */
export function HomePage({ userId, email }: { userId: string; email: string }) {
	const heading = useRef<HTMLHeadingElement>(null);
	const connections = useQuery(connectionsQuery(userId));
	const demo = useDemoMode();
	// A demo never offers to add a connection: its one seeded connection is all there is.
	const firstRun =
		!demo && connections.isSuccess && connections.data.length === 0;

	return (
		<main className="mx-auto grid max-w-5xl gap-6 p-6">
			<header className="grid gap-1">
				<h1
					ref={heading}
					tabIndex={-1}
					className="text-page-title font-semibold"
				>
					DBVision
				</h1>
				<p className="text-reading">
					Explore any database: schema, data and SQL.
				</p>
				<p className="text-ui-sm text-muted-foreground">Signed in as {email}</p>
			</header>
			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
				{firstRun ? (
					<section aria-labelledby="first-connection" className="grid gap-4">
						<div className="grid gap-1">
							<h2
								id="first-connection"
								className="text-view-title font-semibold"
							>
								Add your first connection
							</h2>
							<p className="text-reading text-muted-foreground">
								Paste a URL to fill the form, or type the settings. A read-only
								role is enough.
							</p>
						</div>
						<ConnectionFormPanel
							userId={userId}
							onSaved={() => {
								setTimeout(() => heading.current?.focus());
							}}
						/>
					</section>
				) : (
					<section aria-labelledby="your-connections" className="grid gap-4">
						<div className="flex flex-wrap items-center justify-between gap-4">
							<h2
								id="your-connections"
								className="text-view-title font-semibold"
							>
								Your connections
							</h2>
							{!demo && (
								<Button asChild className="max-md:min-h-11">
									<Link to="/connections/new">
										<PlusIcon aria-hidden="true" />
										New connection
									</Link>
								</Button>
							)}
						</div>
						<ConnectionList userId={userId} pageHeading={heading} />
					</section>
				)}
				<SetupPanel />
			</div>
		</main>
	);
}
