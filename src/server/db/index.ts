import { closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { backupBeforeMigrations } from "./migration-backup.ts";
import * as schema from "./schema.ts";

const migrationsFolder = fileURLToPath(
	new URL("../../../drizzle", import.meta.url),
);

function connectDatabase(dataDir: string) {
	// Holds password hashes, sessions and the auth secret: owner access only.
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const file = join(dataDir, "dbvision.db");
	// The mode only applies on creation; SQLite gives its -wal and -shm files the mode of this file.
	closeSync(openSync(file, "a", 0o600));
	return drizzle({ client: new Database(file), schema });
}

export type MetadataDatabase = ReturnType<typeof connectDatabase>;

function applyMigrations(db: MetadataDatabase, migrations: string) {
	try {
		db.$client.pragma("journal_mode = WAL");
		db.$client.pragma("foreign_keys = ON");
		migrate(db, { migrationsFolder: migrations });
	} catch (error) {
		db.$client.close();
		throw error;
	}
	return db;
}

/** Opens a metadata database and applies fixture migrations synchronously for tests. */
export function openDatabase(dataDir: string, migrations = migrationsFolder) {
	return applyMigrations(connectDatabase(dataDir), migrations);
}

/** Opens the metadata database for the server and backs it up before pending migrations. */
export async function openDatabaseForStartup(
	dataDir: string,
	migrations = migrationsFolder,
) {
	const db = connectDatabase(dataDir);
	try {
		await backupBeforeMigrations(db.$client, dataDir, migrations);
	} catch (error) {
		db.$client.close();
		throw error;
	}
	return applyMigrations(db, migrations);
}
