import sql from "mssql";
import { DriverError, type DriverErrorCode } from "../../domain/errors.ts";

const serverCodes = new Map<number, DriverErrorCode>([
	[102, "syntax"],
	[156, "syntax"],
	[208, "syntax"],
	[262, "permission"],
	[297, "permission"],
	[300, "permission"],
	[916, "permission"],
	[2812, "syntax"],
	[4060, "connection"],
	[16937, "read-only"],
	[16938, "read-only"],
	[18456, "auth"],
]);

type SqlServerError = Error & {
	code?: string;
	number?: number;
	lineNumber?: number;
	info?: { number?: number; lineNumber?: number };
	originalError?: SqlServerError;
	precedingErrors?: SqlServerError[];
};

function deniedPermission(message: string): DriverErrorCode {
	const permission = /\bthe ([a-z ]+) permission was denied\b/i
		.exec(message)?.[1]
		?.toUpperCase();
	return permission &&
		permission !== "SELECT" &&
		!permission.startsWith("VIEW ")
		? "read-only"
		: "permission";
}

export function toDriverError(
	error: unknown,
	fallback: DriverErrorCode = "other",
): DriverError {
	if (error instanceof DriverError) return error;
	if (!(error instanceof Error)) {
		return new DriverError(fallback, "SQL Server operation failed", {
			cause: error,
		});
	}
	const failure: SqlServerError = error;
	const first = failure.precedingErrors?.[0] ?? failure;
	const number =
		first.number ??
		first.originalError?.number ??
		first.originalError?.info?.number;
	const line =
		first.lineNumber ??
		first.originalError?.lineNumber ??
		first.originalError?.info?.lineNumber;
	const code =
		number === 229 || number === 230
			? deniedPermission(first.message)
			: ((number === undefined ? undefined : serverCodes.get(number)) ??
				(error instanceof sql.ConnectionError
					? "connection"
					: first.code === "ETIMEOUT"
						? "timeout"
						: fallback));
	return new DriverError(code, first.message, {
		cause: error,
		position: line && line > 0 ? { line } : undefined,
	});
}
