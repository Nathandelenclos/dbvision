import pg from "pg";
import {
	DriverError,
	type DriverErrorCode,
	lineAndColumn,
} from "../../domain/errors.ts";

// Node.js socket and DNS errors raised before PostgreSQL answers.
const networkErrors = new Set([
	"ECONNREFUSED",
	"ECONNRESET",
	"ENOTFOUND",
	"EAI_AGAIN",
	"ETIMEDOUT",
	"EHOSTUNREACH",
]);

/**
 * Maps an error thrown by `pg` to a DriverError, from its SQLSTATE (PostgreSQL appendix A)
 * or its Node.js error code. `uncoded` applies to errors with neither, such as the timeouts
 * `pg` raises itself while connecting.
 */
export function toDriverError(
	error: unknown,
	uncoded: DriverErrorCode = "other",
	position?: DriverError["position"],
): DriverError {
	if (error instanceof DriverError) return error;
	if (!(error instanceof Error)) {
		return new DriverError(uncoded, String(error), { cause: error });
	}
	const code = "code" in error && error.code != null ? String(error.code) : "";
	return new DriverError(code ? codeOf(code) : uncoded, error.message, {
		cause: error,
		position,
	});
}

/** Maps PostgreSQL's one-based character position to the editor's UTF-16 column. */
export function statementError(
	error: unknown,
	sql: string,
	prefixLength = 0,
): unknown {
	if (!(error instanceof pg.DatabaseError)) return error;
	let remaining = Number(error.position) - 1 - prefixLength;
	let position: DriverError["position"];
	if (Number.isSafeInteger(remaining) && remaining >= 0) {
		let offset = 0;
		for (const character of sql) {
			if (remaining === 0) break;
			remaining--;
			offset += character.length;
		}
		if (remaining === 0) position = lineAndColumn(sql, offset);
	}
	return toDriverError(error, "other", position);
}

function codeOf(code: string): DriverErrorCode {
	if (networkErrors.has(code)) return "connection";
	if (code === "57014") return "timeout"; // query_canceled, raised by statement_timeout
	if (code === "42501") return "permission"; // insufficient_privilege
	if (code === "25006") return "read-only"; // read_only_sql_transaction
	if (code === "3D000") return "connection"; // invalid_catalog_name: the database does not exist
	switch (code.slice(0, 2)) {
		case "08": // connection_exception
			return "connection";
		case "28": // invalid_authorization_specification
			return "auth";
		case "42": // syntax_error_or_access_rule_violation
			return "syntax";
		default:
			return "other";
	}
}

/**
 * True for what `pg` rejects with when the database or the network fails: a DatabaseError
 * from the server, a plain Error for protocol failures, or a socket error (an AggregateError
 * when every address of a host refuses). Any other error, such as a TypeError or a
 * RangeError, is a bug in DBVision and must not pass for an engine error.
 */
export function isDatabaseFailure(error: unknown): boolean {
	if (error instanceof pg.DatabaseError) return true;
	if (!(error instanceof Error)) return false;
	return (
		error.constructor === Error ||
		("code" in error && networkErrors.has(String(error.code)))
	);
}
