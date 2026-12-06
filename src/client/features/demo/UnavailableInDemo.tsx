import { Link } from "@tanstack/react-router";
import { Button } from "../../components/ui/button.tsx";
import { type DemoFeature, demoFeatureText } from "./restrictions.ts";

/** Stands in for a page a demo turns off, so a direct link explains itself instead of failing. */
export function UnavailableInDemo({ feature }: { feature: DemoFeature }) {
	const { title, reason } = demoFeatureText[feature];
	return (
		<main className="mx-auto grid max-w-xl gap-3 p-6">
			<h1 className="text-view-title font-semibold">{title}</h1>
			<p className="text-reading text-muted-foreground">{reason}</p>
			<Button asChild className="justify-self-start max-md:min-h-11">
				<Link to="/">Back to home</Link>
			</Button>
		</main>
	);
}

/** The list of everything a demo turns off, for pages that hide the matching controls. */
export function TurnedOffInDemo() {
	return (
		<aside
			aria-label="Turned off in the demo"
			className="grid gap-2 rounded-md border bg-card p-4"
		>
			<h2 className="font-semibold">Turned off in the demo</h2>
			<ul className="grid gap-1 text-reading text-muted-foreground">
				<li>AI: chat, SQL generation and chart suggestions.</li>
				<li>MCP clients.</li>
				<li>Adding, editing, testing and deleting connections.</li>
				<li>SQL history and account changes.</li>
			</ul>
		</aside>
	);
}
