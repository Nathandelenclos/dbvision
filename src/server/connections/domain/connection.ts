/** `require` encrypts the connection. `verify-full` also verifies the certificate and host. */
export type SslMode = "disable" | "require" | "verify-full";

export type ServerEngine = "postgres" | "mysql" | "mssql";

export type Engine = ServerEngine | "sqlite";

/** Where a saved connection points. A server engine is reached over the network, SQLite is a file. */
export type ConnectionTarget =
	| {
			readonly engine: ServerEngine;
			readonly host: string;
			readonly port: number;
			readonly database: string;
			readonly user: string;
			readonly ssl: SslMode;
	  }
	| { readonly engine: "sqlite"; readonly file: string };

/** A connection a user saved to a target database. Its password never lives here. */
export interface Connection {
	readonly id: string;
	readonly userId: string;
	readonly name: string;
	readonly aiDataMode: AiDataMode;
	readonly target: ConnectionTarget;
}

/** The fields of every engine side by side, as a form or a stored row holds them. */
export interface TargetFields {
	readonly engine: Engine;
	readonly host?: string | null;
	readonly port?: number | null;
	readonly database?: string | null;
	readonly user?: string | null;
	readonly ssl?: SslMode | null;
	readonly file?: string | null;
}

/** The connection cannot be saved as described. The message is safe to show to the user. */
export class InvalidConnectionError extends Error {}

/** An omitted credential may only be reused for the same server and login. */
export function changedTarget(
	current: ConnectionTarget,
	changes: Partial<TargetFields>,
	password: string | null | undefined,
	engines: readonly Engine[],
): ConnectionTarget {
	const target = supportedTarget({ ...current, ...changes }, engines);
	const differentServer =
		current.engine !== target.engine ||
		(current.engine !== "sqlite" &&
			target.engine !== "sqlite" &&
			(current.host !== target.host ||
				current.port !== target.port ||
				current.user !== target.user));
	if (
		differentServer &&
		!(password || (target.engine === "sqlite" && password === null))
	) {
		throw new InvalidConnectionError(
			"Re-enter the password when changing the server or user.",
		);
	}
	return target;
}

/** The user already has a connection with this name. */
export class ConnectionNameTakenError extends Error {
	constructor(name: string) {
		super(`A connection named "${name}" already exists.`);
	}
}

/** `toTarget` for a connection being saved: also refuses an engine DBVision has no driver for. */
export function supportedTarget(
	fields: TargetFields,
	supportedEngines: readonly Engine[],
): ConnectionTarget {
	if (!supportedEngines.includes(fields.engine))
		throw new InvalidConnectionError(
			`No database driver is available for ${fields.engine}.`,
		);
	return toTarget(fields);
}

/**
 * Keeps the fields the engine uses and drops the others.
 * A server engine needs host, port, database and user, and connects without SSL unless told otherwise.
 * SQLite needs a file.
 */
export function toTarget(fields: TargetFields): ConnectionTarget {
	if (fields.engine === "sqlite") {
		if (!fields.file)
			throw new InvalidConnectionError("A sqlite connection requires file.");
		return { engine: "sqlite", file: fields.file };
	}
	const { engine, host, port, database, user } = fields;
	if (!host || port == null || !database || !user)
		throw new InvalidConnectionError(
			`A ${engine} connection requires host, port, database and user.`,
		);
	return { engine, host, port, database, user, ssl: fields.ssl ?? "disable" };
}

import type { AiDataMode } from "./ai-data-mode.ts";
