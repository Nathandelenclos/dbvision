/** Why a call to a target database failed. Routes map it to a response. */
export type DriverErrorCode =
	| "connection"
	| "auth"
	| "timeout"
	| "syntax"
	| "permission"
	| "read-only"
	| "other";

type SqlPosition = { line: number; column?: number };

/** A failure reported by a target database or its driver, with the engine's message. */
export class DriverError extends Error {
	override readonly name = "DriverError";
	readonly code: DriverErrorCode;
	/** 1-based position in the submitted SQL, when reported by the engine. */
	readonly position?: SqlPosition;

	constructor(
		code: DriverErrorCode,
		message: string,
		options?: ErrorOptions & { position?: SqlPosition },
	) {
		super(message, options);
		this.code = code;
		if (options?.position) this.position = options.position;
	}
}

/**
 * Converts a 0-based JavaScript string offset (UTF-16 code units) to a 1-based SQL line and
 * column, the column counting UTF-16 code units too. A PostgreSQL `position` is 1-based and
 * counts characters: convert it to a UTF-16 offset first. An offset outside the text is clamped.
 */
export function lineAndColumn(sql: string, offset: number) {
	const lines = sql.slice(0, Math.max(0, offset)).split(/\r\n|[\r\n]/);
	return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}
