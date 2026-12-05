import { randomUUID } from "node:crypto";
import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	unlinkSync,
} from "node:fs";
import { join } from "node:path";
import type { Database } from "better-sqlite3";

const backupLimit = 5;
const staleCopy = /^\.backup-[\w-]+\.tmp(-journal)?$/;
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
		await sqlite.backup(temporaryFile);
		// Publish only a complete copy, and never replace an existing backup.
		if (existsSync(join(backupDir, filename)))
			throw new Error("Backup name already taken");
		renameSync(temporaryFile, join(backupDir, filename));
	} catch {
		// Best effort: the stale-copy sweep after the next successful backup catches what remains.
		try {
			rmSync(temporaryFile, { force: true });
			rmSync(`${temporaryFile}-journal`, { force: true });
		} catch {}
		throw new Error(
			"Could not prepare a metadata database backup. Check permissions and free space in the data directory's backups folder.",
		);
	}
	// The new backup is safe: failing to tidy old files must not block the upgrade.
	try {
		pruneBackups(backupDir, filename);
	} catch {}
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

	// Leftovers of a copy interrupted by a crash; startup is single-process, so none is in use.
	for (const file of readdirSync(backupDir, { withFileTypes: true }))
		if (file.isFile() && staleCopy.test(file.name))
			unlinkSync(join(backupDir, file.name));
}
