import { useMutation } from "@tanstack/react-query";
import type { ResultSet } from "../../../server/target-databases/domain/port.ts";
import { api } from "../../api.ts";
import { driverRequestError } from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";

export type ChartSource =
	| { type: "table"; schema: string; name: string }
	| { type: "query"; sql: string; maxRows: number; timeoutMs: number };

export function useSuggestCharts(connectionId: string, source: ChartSource) {
	return useMutation({
		mutationFn: () => suggestCharts(connectionId, source),
		retry: false,
		gcTime: 0,
	});
}

async function suggestCharts(connectionId: string, source: ChartSource) {
	const response = await api.api.connections[":id"].charts.suggest.$post({
		param: { id: encodeURIComponent(connectionId) },
		json: { source },
	});
	if (response.status === 409)
		throw new RequestError("AI is not configured.", 409);
	if (response.status === 404) {
		const body: unknown = await response.json().catch(() => null);
		const error =
			body && typeof body === "object" && "error" in body
				? body.error
				: undefined;
		if (error === "Table not found")
			throw new RequestError("This table no longer exists.", 404);
		if (error === "Connection not found")
			throw new RequestError("This connection no longer exists.", 404);
		throw new RequestError("The chart source no longer exists.", 404);
	}
	if (response.status === 502)
		throw new RequestError(
			"Could not suggest charts. Check your AI settings and try again.",
			502,
		);
	if (response.status === 413)
		throw new RequestError("The statement is too large to send.", 413);
	if (!response.ok) throw await driverRequestError(response);
	const body = await response.json();
	// Hono widens the recursive Value type during JSON serialization.
	return { ...body, result: body.result as ResultSet };
}
