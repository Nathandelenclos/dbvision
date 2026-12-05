import { queryOptions } from "@tanstack/react-query";
import { api } from "../../api.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";

export { driverErrorLabel as structureError } from "../../lib/driver-request-error.ts";

const connections = api.api.connections[":id"];
async function getStructure(id: string, signal: AbortSignal) {
	const response = await connections.structure.$get(
		{ param: { id: encodeURIComponent(id) } },
		{ init: { signal } },
	);
	if (response.ok) return response.json();
	throw await driverRequestError(response);
}

export function structureQuery(userId: string, connectionId: string) {
	return queryOptions({
		queryKey: ["structure", userId, connectionId] as const,
		queryFn: ({ signal }) => getStructure(connectionId, signal),
		staleTime: Infinity,
	});
}

async function getTable(
	id: string,
	schema: string,
	table: string,
	signal: AbortSignal,
) {
	const response = await connections.tables[":schema"][":table"].$get(
		{
			param: {
				id: encodeURIComponent(id),
				schema: encodeURIComponent(schema),
				table: encodeURIComponent(table),
			},
		},
		{ init: { signal } },
	);
	if (response.ok) return response.json();
	throw await driverRequestError(response);
}

export function tableQuery(
	userId: string,
	connectionId: string,
	schema: string,
	table: string,
) {
	return queryOptions({
		queryKey: ["structure", userId, connectionId, "tables", schema, table],
		queryFn: ({ signal }) => getTable(connectionId, schema, table, signal),
		staleTime: Infinity,
	});
}

export async function refreshStructure(id: string) {
	const response = await connections.structure.refresh.$post({
		param: { id: encodeURIComponent(id) },
	});
	if (!response.ok) {
		throw await driverRequestError(response);
	}
}
