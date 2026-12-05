import { queryOptions } from "@tanstack/react-query";
import { api } from "../../api.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";

async function getDiagram(
	id: string,
	schema: string | undefined,
	signal: AbortSignal,
) {
	const response = await api.api.connections[":id"].diagram.$get(
		{ param: { id: encodeURIComponent(id) }, query: { schema } },
		{ init: { signal } },
	);
	if (response.ok) return response.json();
	throw await driverRequestError(response);
}

export type Diagram = Awaited<ReturnType<typeof getDiagram>>;
export type DiagramTable = Diagram["tables"][number];

export function diagramQuery(
	userId: string,
	connectionId: string,
	schema: string | undefined,
) {
	return queryOptions({
		queryKey: ["structure", userId, connectionId, "diagram", schema],
		queryFn: ({ signal }) => getDiagram(connectionId, schema, signal),
		staleTime: Infinity,
		retry: false,
	});
}
