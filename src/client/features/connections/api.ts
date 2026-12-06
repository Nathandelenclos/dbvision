import { queryOptions } from "@tanstack/react-query";
import { api, requireOk } from "../../api.ts";
import { RequestError } from "../../lib/request-error.ts";
import type { ConnectionInput, TestInput } from "./form-settings.ts";

export async function listConnections(signal: AbortSignal) {
	const response = await api.api.connections.$get({}, { init: { signal } });
	requireOk(response, "Could not load connections.");
	return response.json();
}

export function connectionsQuery(userId: string) {
	return queryOptions({
		queryKey: ["connections", userId],
		queryFn: ({ signal }) => listConnections(signal),
	});
}

export async function deleteConnection(id: string) {
	const response = await api.api.connections[":id"].$delete({
		param: { id: encodeURIComponent(id) },
	});
	requireOk(response, "Could not delete the connection.");
}

export async function listEngines(signal: AbortSignal) {
	const response = await api.api.engines.$get({}, { init: { signal } });
	requireOk(response, "Could not load database engines.");
	return response.json();
}

async function getConnection(id: string, signal: AbortSignal) {
	const response = await api.api.connections[":id"].$get(
		{ param: { id: encodeURIComponent(id) } },
		{ init: { signal } },
	);
	if (!response.ok)
		throw new RequestError("Could not load the connection.", response.status);
	return response.json();
}

export function connectionQuery(userId: string, connectionId?: string) {
	return queryOptions({
		queryKey: ["connection", userId, connectionId],
		gcTime: 0,
		queryFn: ({ signal }) => getConnection(connectionId ?? "", signal),
		enabled: !!connectionId,
	});
}

export const passwordReentry =
	"Re-enter the password when changing the server or user.";

async function connectionFailure(response: Response, message: string) {
	if (response.status === 400) {
		const body: unknown = await response.json().catch(() => undefined);
		if (
			body &&
			typeof body === "object" &&
			"error" in body &&
			body.error === passwordReentry
		) {
			return new RequestError(passwordReentry, 400);
		}
	}
	return new RequestError(message, response.status);
}

export async function saveConnection(input: ConnectionInput, id?: string) {
	const response = id
		? await api.api.connections[":id"].$patch({
				param: { id: encodeURIComponent(id) },
				json: forSavedConnection(input),
			})
		: await api.api.connections.$post({ json: input });
	if (!response.ok)
		throw await connectionFailure(response, "Could not save the connection.");
}

export async function testConnection(input: TestInput, id?: string) {
	const response = id
		? await api.api.connections[":id"].test.$post({
				param: { id: encodeURIComponent(id) },
				json: forSavedConnection(input),
			})
		: await api.api.connections.test.$post({ json: input });
	if (!response.ok)
		throw await connectionFailure(response, "Could not test the connection.");
	return response.json();
}

function forSavedConnection<T extends TestInput>(input: T) {
	// The server requires an explicit null when switching from a server to SQLite.
	return input.engine === "sqlite" ? { ...input, password: null } : input;
}
