import { randomUUID } from "node:crypto";
import {
	closeSync,
	linkSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	unlinkSync,
} from "node:fs";
import { join } from "node:path";
import type { Database } from "better-sqlite3";

const backupLimit = 5;
const backupName =
	/^dbvision-[\w-]+-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)\.sqlite$/;

export async function backupBeforeMigrations(
	sqlite: Database,
	dataDir: string,
	migrations: string,
) {
	const hasLedger = sqlite
		.prepare(
			"SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = '__drizzle_migrations'",
		)
		.get();
	if (!hasLedger) return;

	const latest = sqlite
		.prepare<[], { created_at: number | null }>(
			"SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1",
		)
		.get();
	const { entries }: { entries: { tag: string; when: number }[] } = JSON.parse(
		readFileSync(join(migrations, "meta", "_journal.json"), "utf8"),
	);
	// Drizzle uses the latest created_at as its cutoff and stores the SQL hash separately.
	const lastAppliedTime = latest ? Number(latest.created_at) : -Infinity;
	if (!entries.some(({ when }) => when > lastAppliedTime)) return;

	const tag =
		entries.find(({ when }) => when === lastAppliedTime)?.tag ?? "empty";
	const backupDir = join(dataDir, "backups");
	const timestamp = new Date().toISOString().replaceAll(":", "-");
	const filename = `dbvision-${tag}-${timestamp}.sqlite`;
	const temporaryFile = join(backupDir, `.backup-${randomUUID()}.tmp`);
	try {
		mkdirSync(backupDir, { recursive: true, mode: 0o700 });
		closeSync(openSync(temporaryFile, "wx", 0o600));
		try {
			await sqlite.backup(temporaryFile);
			// Publish only a complete copy, without overwriting an existing backup.
			linkSync(temporaryFile, join(backupDir, filename));
		} finally {
			unlinkSync(temporaryFile);
		}
		pruneBackups(backupDir, filename);
	} catch {
		throw new Error(
			"Could not prepare a metadata database backup. Check permissions and free space in the data directory's backups folder.",
		);
	}
}

function pruneBackups(backupDir: string, latest: string) {
	const backups = readdirSync(backupDir, { withFileTypes: true }).flatMap(
		(file) => {
			const timestamp =
				file.name !== latest &&
				file.isFile() &&
				file.name.match(backupName)?.[1];
			return timestamp ? [{ name: file.name, timestamp }] : [];
		},
	);
	backups.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
	for (const { name } of backups.slice(backupLimit - 1))
		unlinkSync(join(backupDir, name));
}
