import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { ResultSet } from "../../../server/target-databases/domain/port.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";

export const queryLimits = {
	maxRows: { min: 1, max: 10_000, defaultValue: 1000 },
	timeoutMs: { min: 1000, max: 300_000, defaultValue: 30_000 },
};

const completionSchema = z.record(z.string(), z.array(z.string()));

function connectionUrl(connectionId: string) {
	return `/api/connections/${encodeURIComponent(connectionId)}`;
}

export function completionsQuery(userId: string, connectionId: string) {
	return queryOptions({
		queryKey: ["structure", userId, connectionId, "completions"],
		queryFn: async ({ signal }) => {
			const response = await fetch(
				`${connectionUrl(connectionId)}/completions`,
				{ signal },
			);
			if (!response.ok) throw await driverRequestError(response);
			return completionSchema.parse(await response.json());
		},
		staleTime: Infinity,
	});
}

export type QueryInput = { sql: string; maxRows: number; timeoutMs: number };
type QueryResult = ResultSet & { durationMs: number };

export async function executeSql(
	connectionId: string,
	input: QueryInput,
): Promise<QueryResult> {
	const response = await fetch(`${connectionUrl(connectionId)}/query`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});
	if (!response.ok) throw await driverRequestError(response);
	return response.json();
}
