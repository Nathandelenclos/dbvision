import type { createSecretBox } from "../../crypto/secret-box.ts";
import type { MetadataDatabase } from "../../db/index.ts";
import { connection as table } from "../../db/schema.ts";
import {
	type Connection,
	ConnectionNameTakenError,
	toTarget,
} from "../domain/connection.ts";
import type { ConnectionRepository } from "../domain/connection-repository.ts";
import { ownedConnection } from "./owned-connection.ts";

type SecretSealer = Pick<ReturnType<typeof createSecretBox>, "seal">;

/** Stores connections in the metadata database. Passwords are sealed before they reach it (ADR-0009). */
export function createDrizzleConnectionRepository(
	db: MetadataDatabase,
	secretBox: SecretSealer,
): ConnectionRepository {
	// Every engine column is written, so a change of engine clears the fields of the previous one.
	const columns = ({ name, target }: Connection) => ({
		name,
		engine: target.engine,
		host: null,
		port: null,
		database: null,
		username: null,
		ssl: null,
		file: null,
		...(target.engine === "sqlite"
			? { file: target.file }
			: {
					host: target.host,
					port: target.port,
					database: target.database,
					username: target.user,
					ssl: target.ssl,
				}),
	});

	const sealed = (password: string | null | undefined) =>
		password == null ? password : secretBox.seal(password);

	return {
		async add(connection, password) {
			const { id, userId, name } = connection;
			unlessNameTaken(name, () =>
				db
					.insert(table)
					.values({
						id,
						userId,
						...columns(connection),
						password: sealed(password),
					})
					.run(),
			);
		},

		async update(userId, id, change) {
			const owned = ownedConnection(userId, id);
			return db.transaction(
				(tx) => {
					const row = tx
						.select({
							name: table.name,
							engine: table.engine,
							host: table.host,
							port: table.port,
							database: table.database,
							user: table.username,
							ssl: table.ssl,
							file: table.file,
						})
						.from(table)
						.where(owned)
						.get();
					if (!row) return false;
					const { connection, password } = change({
						id,
						userId,
						name: row.name,
						target: toTarget(row),
					});
					unlessNameTaken(connection.name, () =>
						tx
							.update(table)
							// Drizzle leaves a column out of the update when its value is undefined.
							.set({ ...columns(connection), password: sealed(password) })
							.where(owned)
							.run(),
					);
					return true;
				},
				{ behavior: "immediate" },
			);
		},

		async remove(userId, id) {
			return (
				db.delete(table).where(ownedConnection(userId, id)).run().changes > 0
			);
		},
	};
}

/** Turns a violation of the unique (user, name) index into the domain error. */
function unlessNameTaken(name: string, write: () => unknown) {
	try {
		write();
	} catch (error) {
		if (isUniqueViolation(error)) throw new ConnectionNameTakenError(name);
		throw error;
	}
}

/** better-sqlite3 throws the error itself; Drizzle keeps it as `cause` when it wraps it. */
function isUniqueViolation(error: unknown): boolean {
	return (
		error instanceof Error &&
		(("code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE") ||
			isUniqueViolation(error.cause))
	);
}
