import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.ts";

const migrationsFolder = fileURLToPath(
	new URL("../../../drizzle", import.meta.url),
);

/**
 * Opens `<dataDir>/dbvision.db` and applies pending migrations.
 * Throws when a migration fails, so the server never starts on a partial schema.
 */
export function openDatabase(dataDir: string, migrations = migrationsFolder) {
	mkdirSync(dataDir, { recursive: true });
	const sqlite = new Database(join(dataDir, "dbvision.db"));
	sqlite.pragma("journal_mode = WAL");
	sqlite.pragma("foreign_keys = ON");
	const db = drizzle({ client: sqlite, schema });
	try {
		migrate(db, { migrationsFolder: migrations });
	} catch (error) {
		sqlite.close();
		throw error;
	}
	return db;
}

export type MetadataDatabase = ReturnType<typeof openDatabase>;
