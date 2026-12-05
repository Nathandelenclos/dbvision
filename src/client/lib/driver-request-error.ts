import type { DriverErrorCode } from "../../server/target-databases/domain/port.ts";
import { RequestError } from "./request-error.ts";

const driverCodes: Record<DriverErrorCode, true> = {
	connection: true,
	auth: true,
	timeout: true,
	syntax: true,
	permission: true,
	"read-only": true,
	other: true,
};

class DriverRequestError extends RequestError {
	readonly code: string | undefined;

	constructor(status: number, code: string | undefined) {
		super("Database request failed.", status);
		this.code = code;
	}
}

export async function driverRequestError(response: Response) {
	const body: { error?: { code?: unknown } } | null = await response
		.json()
		.catch(() => null);
	const code = body?.error?.code;
	return new DriverRequestError(
		response.status,
		typeof code === "string" && Object.hasOwn(driverCodes, code)
			? code
			: undefined,
	);
}

export function driverErrorLabel(error: Error, fallback: string) {
	return error instanceof DriverRequestError && error.code
		? `${fallback} (${error.code})`
		: fallback;
}
