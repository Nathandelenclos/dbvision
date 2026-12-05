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

type SqlPosition = { line: number; column?: number };

export class DriverRequestError extends RequestError {
	readonly code: string | undefined;
	readonly position: SqlPosition | undefined;

	constructor(
		status: number,
		code: string | undefined,
		position?: SqlPosition,
	) {
		super("Database request failed.", status);
		this.code = code;
		this.position = position;
	}
}

export async function driverRequestError(response: Response) {
	const body: {
		error?: { code?: unknown; position?: { line?: unknown; column?: unknown } };
	} | null = await response.json().catch(() => null);
	const code = body?.error?.code;
	const { line, column } = body?.error?.position ?? {};
	const position =
		typeof line === "number" && Number.isSafeInteger(line) && line > 0
			? {
					line,
					column:
						typeof column === "number" &&
						Number.isSafeInteger(column) &&
						column > 0
							? column
							: undefined,
				}
			: undefined;
	return new DriverRequestError(
		response.status,
		typeof code === "string" && Object.hasOwn(driverCodes, code)
			? code
			: undefined,
		position,
	);
}

export function driverErrorLabel(error: Error, fallback: string) {
	return error instanceof DriverRequestError && error.code
		? `${fallback} (${error.code})`
		: fallback;
}
