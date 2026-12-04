import type { SealedSecret } from "../../crypto/secret-box.ts";
import type { Connection } from "./connection.ts";

/**
 * Stores the connections users save. Every method is scoped to the owner: another user's
 * connection is treated as missing. Passwords go in as plaintext and never come out.
 */
export interface ConnectionRepository {
	/** Throws `ConnectionNameTakenError` when the user already has a connection with this name. */
	add(connection: Connection, password: string | null): Promise<void>;
	/**
	 * Reads and changes the connection atomically. Returns false if the user has no such connection.
	 * `password` undefined keeps the stored one, null removes it, a string replaces it.
	 * Throws `ConnectionNameTakenError` like `add`.
	 */
	update(
		userId: string,
		id: string,
		change: (current: Connection) => {
			connection: Connection;
			password: string | null | undefined;
		},
	): Promise<boolean>;
	/** False when the user has no such connection. */
	remove(userId: string, id: string): Promise<boolean>;
}

/** A saved connection with its password as stored: sealed (ADR-0009), or null when it has none. */
export interface StoredConnection {
	readonly connection: Connection;
	readonly password: SealedSecret | null;
}

/**
 * Reads saved connections for the use cases that reach their database. Scoped to the owner
 * like `ConnectionRepository`: another user's connection is treated as missing.
 */
export interface StoredConnections {
	find(userId: string, id: string): Promise<StoredConnection | undefined>;
}
