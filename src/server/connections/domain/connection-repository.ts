import type { Connection } from "./connection.ts";

/**
 * Stores the connections users save. Every method is scoped to the owner: another user's
 * connection is treated as missing. Passwords go in as plaintext and never come out.
 */
export interface ConnectionRepository {
	find(userId: string, id: string): Promise<Connection | undefined>;
	/** Throws `ConnectionNameTakenError` when the user already has a connection with this name. */
	add(connection: Connection, password: string | null): Promise<void>;
	/**
	 * `password` undefined keeps the stored one, null removes it, a string replaces it.
	 * Throws `ConnectionNameTakenError` like `add`.
	 */
	update(connection: Connection, password?: string | null): Promise<void>;
	/** False when the user has no such connection. */
	remove(userId: string, id: string): Promise<boolean>;
}
