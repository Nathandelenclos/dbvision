import { queryOptions } from "@tanstack/react-query";
import type { DriverErrorCode } from "../../../server/target-databases/domain/port.ts";
import { api } from "../../api.ts";
import { RequestError } from "../../lib/request-error.ts";

const connections = api.api.connections[":id"];
const driverCodes: Record<DriverErrorCode, true> = {
	connection: true,
	auth: true,
	timeout: true,
	syntax: true,
	permission: true,
	"read-only": true,
	other: true,
};

class StructureRequestError extends RequestError {
	readonly code: string | undefined;

	constructor(status: number, code: string | undefined) {
		super("Structure request failed.", status);
		this.code = code;
	}
}

async function structureFailure(response: Response) {
	const body: { error?: { code?: unknown } } | null = await response
		.json()
		.catch(() => null);
	const code = body?.error?.code;
	return new StructureRequestError(
		response.status,
		typeof code === "string" && Object.hasOwn(driverCodes, code)
			? code
			: undefined,
	);
}

export function structureError(error: Error, fallback: string) {
	return error instanceof StructureRequestError && error.code
		? `${fallback} (${error.code})`
		: fallback;
}

export async function getStructure(id: string, signal: AbortSignal) {
	const response = await connections.structure.$get(
		{ param: { id: encodeURIComponent(id) } },
		{ init: { signal } },
	);
	if (response.ok) return response.json();
	throw await structureFailure(response);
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
	throw await structureFailure(response);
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
		throw await structureFailure(response);
	}
}
