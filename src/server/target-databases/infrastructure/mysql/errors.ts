import { DriverError, type DriverErrorCode } from "../../domain/errors.ts";

const serverCodes = new Map<number, DriverErrorCode>([
	[1045, "auth"],
	[1049, "connection"],
	[1064, "syntax"],
	[1146, "syntax"],
	[1142, "permission"],
	[1143, "permission"],
	[1227, "permission"],
	[1792, "read-only"],
	[3024, "timeout"],
]);

const clientCodes = new Map<string, DriverErrorCode>([
	["ECONNREFUSED", "connection"],
	["ECONNRESET", "connection"],
	["ENOTFOUND", "connection"],
	["ETIMEDOUT", "connection"],
	["PROTOCOL_CONNECTION_LOST", "connection"],
	["PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED", "auth"],
]);

export function toDriverError(
	error: Error & { errno?: unknown; code?: unknown },
	fallback: DriverErrorCode = "other",
): DriverError {
	const code =
		(typeof error.errno === "number"
			? serverCodes.get(error.errno)
			: undefined) ??
		(typeof error.code === "string"
			? clientCodes.get(error.code)
			: undefined) ??
		fallback;
	const line =
		error.errno === 1064
			? /\bat line (\d+)\s*$/.exec(error.message)?.[1]
			: undefined;
	return new DriverError(code, error.message, {
		cause: error,
		position: line ? { line: Number(line) } : undefined,
	});
}
