import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { sessionQuery } from "../auth/index.ts";
import { useDemoMode } from "../demo/index.ts";
import { llmSettingsQuery } from "./api.ts";

export function useLlmConfigured() {
	const { data: session } = useQuery({ ...sessionQuery, enabled: false });
	// A demo has no AI key, and the server refuses the settings request.
	const demo = useDemoMode();
	const { data, isPending, isError, refetch } = useQuery({
		...llmSettingsQuery(session?.user.id),
		enabled: !demo && !!session?.user.id,
	});
	return { configured: data?.configured, isPending, isError, refetch };
}

export function AiSettingsRequired() {
	return (
		<p className="text-sm text-muted-foreground">
			Save an API key to use AI.{" "}
			<Link to="/settings/ai" className="text-foreground underline">
				Configure AI
			</Link>
		</p>
	);
}
