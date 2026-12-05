import { queryOptions } from "@tanstack/react-query";
import { api } from "../../api.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";

export const queryLimits = {
	maxRows: { min: 1, max: 10_000, defaultValue: 1000 },
	timeoutMs: { min: 1000, max: 300_000, defaultValue: 30_000 },
};

const connection = api.api.connections[":id"];

export function completionsQuery(userId: string, connectionId: string) {
	return queryOptions({
		queryKey: ["structure", userId, connectionId, "completions"],
		queryFn: async ({ signal }) => {
			const response = await connection.completions.$get(
				{ param: { id: encodeURIComponent(connectionId) } },
				{ init: { signal } },
			);
			if (!response.ok) throw await driverRequestError(response);
			return response.json();
		},
		staleTime: Infinity,
	});
}

export type QueryInput = { sql: string; maxRows: number; timeoutMs: number };

export async function executeSql(connectionId: string, input: QueryInput) {
	const response = await connection.query.$post({
		param: { id: encodeURIComponent(connectionId) },
		json: input,
	});
	if (response.status === 413)
		throw new RequestError("The statement is too large to send.", 413);
	if (!response.ok) throw await driverRequestError(response);
	return response.json();
}
