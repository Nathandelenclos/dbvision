import type { DriverErrorCode } from "../../../server/target-databases/domain/port.ts";
import { api } from "../../api.ts";
import { RequestError } from "../../lib/request-error.ts";

const connections = api.api.connections[":id"];
const driverCodes: ReadonlySet<string> = new Set<DriverErrorCode>([
	"connection",
	"auth",
	"timeout",
	"syntax",
	"permission",
	"read-only",
	"other",
]);

async function structureFailure(response: Response, message: string) {
	const body: { error?: { code?: unknown } } | null = await response
		.json()
		.catch(() => null);
	const code = body?.error?.code;
	if (typeof code === "string" && driverCodes.has(code)) {
		message += ` (${code})`;
	}
	return new RequestError(message, response.status);
}

export function structureError(error: Error, fallback: string) {
	return error instanceof RequestError ? error.message : fallback;
}

export async function getStructure(id: string, signal: AbortSignal) {
	const response = await connections.structure.$get(
		{ param: { id: encodeURIComponent(id) } },
		{ init: { signal } },
	);
	if (response.ok) return response.json();
	throw await structureFailure(response, "Could not load structure.");
}

export async function getTable(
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
	throw await structureFailure(response, "Could not load columns.");
}

export async function refreshStructure(id: string) {
	const response = await connections.structure.refresh.$post({
		param: { id: encodeURIComponent(id) },
	});
	if (!response.ok) {
		throw await structureFailure(response, "Could not refresh structure.");
	}
}
