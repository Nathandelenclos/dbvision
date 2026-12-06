import { Link } from "@tanstack/react-router";
import { Button } from "../../components/ui/button.tsx";
import { ConnectionFormPanel } from "./ConnectionFormPanel.tsx";

export function ConnectionFormPage({
	userId,
	connectionId,
	onSaved,
}: {
	userId: string;
	connectionId?: string;
	onSaved: () => void | Promise<void>;
}) {
	return (
		<main className="mx-auto grid max-w-3xl gap-6 p-6">
			<header className="flex flex-wrap items-center justify-between gap-4">
				<h1 className="text-view-title font-semibold">
					{connectionId ? "Edit connection" : "New connection"}
				</h1>
				<Button asChild variant="outline" className="max-md:min-h-11">
					<Link to="/connections">Cancel</Link>
				</Button>
			</header>
			<ConnectionFormPanel
				userId={userId}
				connectionId={connectionId}
				onSaved={onSaved}
			/>
		</main>
	);
}
