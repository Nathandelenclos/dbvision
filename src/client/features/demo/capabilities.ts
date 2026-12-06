import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "../../api.ts";
import { RequestError } from "../../lib/request-error.ts";

/** What this server instance turns on. Read once: it cannot change while the server runs. */
export const capabilitiesQuery = queryOptions({
	queryKey: ["capabilities"],
	queryFn: async () => {
		const response = await api.api.capabilities.$get();
		if (!response.ok) {
			throw new RequestError("Could not reach the server.", response.status);
		}
		return response.json();
	},
	staleTime: Number.POSITIVE_INFINITY,
});

/**
 * Whether this instance is the public demo (ADR-0019). `main.tsx` loads the capabilities
 * before the first render; this hook only reads the cache, so a screen never waits for it
 * and a missing answer means a regular instance. The server refuses disabled features
 * either way: the client only explains them.
 */
export function useDemoMode() {
	const { data } = useQuery({ ...capabilitiesQuery, enabled: false });
	return data?.demoMode === true;
}
