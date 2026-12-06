import { Link } from "@tanstack/react-router";
import { CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import { TurnedOffInDemo, useDemoMode } from "../demo/index.ts";
import { useLlmConfigured } from "../llm/index.ts";
import { CopyCommand } from "./CopyCommand.tsx";

function aiStatus({
	configured,
	isPending,
	isError,
}: ReturnType<typeof useLlmConfigured>) {
	if (isError) return { text: "Could not check", done: false };
	if (isPending) return { text: "Checking…", done: false };
	return configured
		? { text: "Configured", done: true }
		: { text: "Not set", done: false };
}

/** What is left to set up once a database is connected: the AI key and the MCP clients. */
export function SetupPanel() {
	return useDemoMode() ? <TurnedOffInDemo /> : <SetupSteps />;
}

function SetupSteps() {
	const llm = useLlmConfigured();
	const status = aiStatus(llm);
	const Icon = status.done ? CircleCheckIcon : CircleDashedIcon;
	const endpoint = `${window.location.origin}/mcp`;

	return (
		<aside aria-label="Next steps" className="grid content-start gap-4">
			<section className="grid gap-2 rounded-md border bg-card p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="font-semibold">AI key</h2>
					<p
						role="status"
						className="flex items-center gap-1 text-ui-sm text-muted-foreground"
					>
						<Icon
							aria-hidden="true"
							className={`size-4 ${status.done ? "text-success" : ""}`}
						/>
						{status.text}
					</p>
				</div>
				<p className="text-reading text-muted-foreground">
					Chat, natural language to SQL and chart suggestions use your own
					OpenAI, Anthropic or Mistral key.
				</p>
				<Button
					asChild
					variant="outline"
					className="justify-self-start max-md:min-h-11"
				>
					<Link to="/settings/ai">
						{llm.configured ? "Manage the AI key" : "Add an API key"}
					</Link>
				</Button>
			</section>
			<section className="grid gap-3 rounded-md border bg-card p-4">
				<h2 className="font-semibold">MCP clients</h2>
				<p className="text-reading text-muted-foreground">
					Claude Code, Codex and other MCP clients can query the connections you
					approve. Run one of these, then sign in when the client asks.
				</p>
				<CopyCommand
					label="Claude Code"
					command={`claude mcp add --transport http dbvision ${endpoint}`}
				/>
				<CopyCommand
					label="Codex"
					command={`codex mcp add dbvision --url ${endpoint}`}
				/>
				<Button
					asChild
					variant="outline"
					className="justify-self-start max-md:min-h-11"
				>
					<Link to="/settings/mcp-clients">Manage MCP access</Link>
				</Button>
			</section>
		</aside>
	);
}
