import { and, eq } from "drizzle-orm";
import type { createSecretBox } from "../../crypto/secret-box.ts";
import type { MetadataDatabase } from "../../db/index.ts";
import { connection as table } from "../../db/schema.ts";
import {
	type Connection,
	ConnectionNameTakenError,
	toTarget,
} from "../domain/connection.ts";
import type { ConnectionRepository } from "../domain/connection-repository.ts";

type SecretSealer = Pick<ReturnType<typeof createSecretBox>, "seal">;

/** Stores connections in the metadata database. Passwords are sealed before they reach it (ADR-0009). */
export function createDrizzleConnectionRepository(
	db: MetadataDatabase,
	secretBox: SecretSealer,
): ConnectionRepository {
	const owned = (userId: string, id: string) =>
		and(eq(table.userId, userId), eq(table.id, id));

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
		async find(userId, id) {
			const row = db
				.select({
					id: table.id,
					userId: table.userId,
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
				.where(owned(userId, id))
				.get();
			return (
				row && {
					id: row.id,
					userId: row.userId,
					name: row.name,
					target: toTarget(row),
				}
			);
		},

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

		async update(connection, password) {
			const { id, userId, name } = connection;
			unlessNameTaken(name, () =>
				db
					.update(table)
					// Drizzle leaves a column out of the update when its value is undefined.
					.set({ ...columns(connection), password: sealed(password) })
					.where(owned(userId, id))
					.run(),
			);
		},

		async remove(userId, id) {
			return db.delete(table).where(owned(userId, id)).run().changes > 0;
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
