import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { ResultSet } from "../../../server/target-databases/domain/port.ts";
import { api } from "../../api.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";
import { retryTransient } from "../auth/index.ts";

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

export async function generateSql(connectionId: string, request: string) {
	const response = await connection.sql.generate.$post({
		param: { id: encodeURIComponent(connectionId) },
		json: { request },
	});
	if (response.status === 400)
		throw new RequestError("Use 2,000 characters or fewer.", 400);
	if (response.status === 502)
		throw new RequestError(
			"Could not generate SQL. Check your AI settings and try again.",
			502,
		);
	if (!response.ok)
		throw new RequestError("Could not generate SQL.", response.status);
	return response.json();
}

export async function executeSql(connectionId: string, input: QueryInput) {
	const response = await connection.query.$post({
		param: { id: encodeURIComponent(connectionId) },
		json: input,
	});
	if (response.status === 413)
		throw new RequestError("The statement is too large to send.", 413);
	if (!response.ok) throw await driverRequestError(response);
	const result = await response.json();
	// Hono widens the recursive Value type during JSON serialization.
	return { ...result, rows: result.rows as ResultSet["rows"] };
}

type HistoryCursor = { id: string; createdAt: string };

export function sqlHistoryQuery(userId: string, connectionId: string) {
	return infiniteQueryOptions({
		queryKey: ["sql-history", userId, connectionId],
		initialPageParam: null as HistoryCursor | null,
		queryFn: async ({ pageParam, signal }) => {
			const response = await api.api.executions.$get(
				{
					query: {
						origin: "sql-editor",
						connectionId,
						...(pageParam && {
							beforeId: pageParam.id,
							beforeCreatedAt: pageParam.createdAt,
						}),
					},
				},
				{ init: { signal } },
			);
			if (!response.ok)
				throw new RequestError(
					"Could not load query history.",
					response.status,
				);
			return response.json();
		},
		getNextPageParam: (page) => page.nextCursor,
		retry: retryTransient,
		gcTime: 0,
	});
}
