import { queryOptions, useQuery } from "@tanstack/react-query";
import { api } from "../../api.ts";
import { RequestError } from "../../lib/request-error.ts";

/** What this server instance turns on. Read once: it cannot change while the server runs. */
export const capabilitiesQuery = queryOptions({
	queryKey: ["capabilities"],
	queryFn: async ({ signal }) => {
		const response = await api.api.capabilities.$get(undefined, {
			init: { signal },
		});
		if (!response.ok) {
			throw new RequestError("Could not reach the server.", response.status);
		}
		return response.json();
	},
	staleTime: Number.POSITIVE_INFINITY,
});

/** Reads the instance mode cached by CapabilitiesGate (ADR-0019). */
export function useDemoMode() {
	const { data } = useQuery({ ...capabilitiesQuery, enabled: false });
	return data?.demoMode === true;
}
