import type { Context } from "hono";
import {
	type DriverError,
	type DriverErrorCode,
	driverErrorMessages,
} from "../target-databases/domain/port.ts";

// The caller's SQL or rights are at fault (4xx), or the target database is (5xx).
const statuses = {
	syntax: 400,
	permission: 403,
	"read-only": 403,
	timeout: 504,
	connection: 502,
	auth: 502,
	other: 502,
} as const satisfies Record<DriverErrorCode, number>;

/**
 * The response to a request that failed in a target database: the status of the error's code
 * and a public message, with the position in the submitted SQL when the engine gave one.
 * Only a `DriverError` goes through here. Any other error may hold credentials in its message.
 */
export function driverErrorResponse(c: Context, error: DriverError) {
	const { code, position } = error;
	return c.json(
		{
			error: {
				code,
				message: driverErrorMessages[code],
				...(position && { position }),
			},
		},
		statuses[code],
	);
}
