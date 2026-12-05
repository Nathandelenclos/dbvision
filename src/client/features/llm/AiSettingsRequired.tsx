import { useQuery } from "@tanstack/react-query";
import { sessionQuery } from "../auth/index.ts";
import { llmSettingsQuery } from "./api.ts";

export function useLlmConfigured() {
	const { data: session } = useQuery({ ...sessionQuery, enabled: false });
	return useQuery(llmSettingsQuery(session?.user.id)).data?.configured === true;
}

export function AiSettingsRequired() {
	return (
		<p className="text-sm text-muted-foreground">
			Save an API key to use AI.{" "}
			<a href="/settings/ai" className="text-foreground underline">
				Configure AI
			</a>
		</p>
	);
}
