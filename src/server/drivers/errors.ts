/** Why a call to a target database failed. Routes map it to a response. */
export type DriverErrorCode =
	| "connection"
	| "auth"
	| "timeout"
	| "syntax"
	| "permission"
	| "read-only"
	| "other";

/** A failure reported by a target database or its driver, with the engine's message. */
export class DriverError extends Error {
	override readonly name = "DriverError";
	readonly code: DriverErrorCode;

	constructor(code: DriverErrorCode, message: string, options?: ErrorOptions) {
		super(message, options);
		this.code = code;
	}
}
