import { api, requireOk } from "../../api.ts";

export async function listConnections(signal: AbortSignal) {
	const response = await api.api.connections.$get({}, { init: { signal } });
	requireOk(response, "Could not load connections.");
	return response.json();
}

export async function deleteConnection(id: string) {
	const response = await api.api.connections[":id"].$delete({
		param: { id: encodeURIComponent(id) },
	});
	requireOk(response, "Could not delete the connection.");
}
