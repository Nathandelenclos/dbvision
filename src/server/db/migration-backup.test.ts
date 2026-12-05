import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import Database from "better-sqlite3";
import { expect, it, onTestFinished, vi } from "vitest";
import { newDataDir } from "../testing/app.ts";
import { openDatabaseForStartup } from "./index.ts";

const firstMigration = { tag: "0000_notes", when: 1 };
const secondMigration = { tag: "0001_add_title", when: 2 };

function migrationsFolder(upgrade: boolean) {
	const folder = newDataDir();
	mkdirSync(join(folder, "meta"));
	writeFileSync(
		join(folder, "meta", "_journal.json"),
		JSON.stringify({
			entries: upgrade ? [firstMigration, secondMigration] : [firstMigration],
		}),
	);
	writeFileSync(
		join(folder, `${firstMigration.tag}.sql`),
		"CREATE TABLE notes (id INTEGER PRIMARY KEY)",
	);
	if (upgrade) {
		writeFileSync(
			join(folder, `${secondMigration.tag}.sql`),
			"ALTER TABLE notes ADD COLUMN title TEXT",
		);
	}
	return folder;
}

async function openTestDatabase(dataDir: string, upgrade: boolean) {
	const db = await openDatabaseForStartup(dataDir, migrationsFolder(upgrade));
	onTestFinished(() => {
		db.$client.close();
	});
	return db;
}

async function seedPreviousDatabase(dataDir: string) {
	const db = await openTestDatabase(dataDir, false);
	db.$client.exec("INSERT INTO notes VALUES (42)");
	return db;
}

function readNotes(sqlite: Database.Database) {
	return sqlite.prepare("SELECT * FROM notes").all();
}

it("keeps the previous schema and committed data in a private backup before upgrading", async () => {
	const dataDir = newDataDir();
	const previous = await seedPreviousDatabase(dataDir);
	expect(statSync(`${previous.$client.name}-wal`).size).toBeGreaterThan(0);

	const db = await openTestDatabase(dataDir, true);

	const backupDir = join(dataDir, "backups");
	const files = readdirSync(backupDir);
	expect(files).toEqual([
		expect.stringMatching(
			/^dbvision-0000_notes-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.sqlite$/,
		),
	]);
	const [filename] = files;
	assert.ok(filename);
	const backupPath = join(backupDir, filename);
	expect(statSync(backupPath).mode & 0o777).toBe(0o600);
	const backup = new Database(backupPath, { readonly: true });
	onTestFinished(() => {
		backup.close();
	});
	expect(readNotes(backup)).toEqual([{ id: 42 }]);
	expect(readNotes(db.$client)).toEqual([{ id: 42, title: null }]);
});

it("starts a fresh database without creating a backup", async () => {
	const dataDir = newDataDir();
	await openTestDatabase(dataDir, true);

	expect(existsSync(join(dataDir, "backups"))).toBe(false);
});

it("restarts an up-to-date database without creating a backup", async () => {
	const dataDir = newDataDir();
	await seedPreviousDatabase(dataDir);

	await openTestDatabase(dataDir, false);

	expect(existsSync(join(dataDir, "backups"))).toBe(false);
});

it("backs up an existing migration ledger with no applied entries as empty", async () => {
	const dataDir = newDataDir();
	const previous = new Database(join(dataDir, "dbvision.db"));
	previous.exec(
		"CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)",
	);
	previous.close();

	await openTestDatabase(dataDir, false);

	expect(readdirSync(join(dataDir, "backups"))).toEqual([
		expect.stringMatching(/^dbvision-empty-/),
	]);
});

it("leaves the previous schema in place if the backup directory cannot be created", async () => {
	const dataDir = newDataDir();
	const previous = await seedPreviousDatabase(dataDir);
	writeFileSync(join(dataDir, "backups"), "");

	await expect(
		openDatabaseForStartup(dataDir, migrationsFolder(true)),
	).rejects.toThrow("Could not prepare a metadata database backup");
	expect(readNotes(previous.$client)).toEqual([{ id: 42 }]);
});

it("cleans up an interrupted copy and omits the underlying error from startup output", async () => {
	const dataDir = newDataDir();
	const previous = await seedPreviousDatabase(dataDir);
	const backup = vi
		.spyOn(Database.prototype, "backup")
		.mockRejectedValueOnce(new Error(`Write failed inside ${dataDir}`));

	try {
		await expect(
			openDatabaseForStartup(dataDir, migrationsFolder(true)),
		).rejects.toEqual(
			new Error(
				"Could not prepare a metadata database backup. Check permissions and free space in the data directory's backups folder.",
			),
		);
		expect(readdirSync(join(dataDir, "backups"))).toEqual([]);
		expect(readNotes(previous.$client)).toEqual([{ id: 42 }]);
	} finally {
		backup.mockRestore();
	}
});

it("keeps the new backup and four previous backups even if the clock moved back", async () => {
	const dataDir = newDataDir();
	await seedPreviousDatabase(dataDir);
	const backupDir = join(dataDir, "backups");
	mkdirSync(backupDir);
	const oldBackups = Array.from({ length: 6 }, (_, index) => {
		const tag = index === 0 ? "0001_newer_tag" : firstMigration.tag;
		const name = `dbvision-${tag}-2999-01-0${index + 1}T00-00-00.000Z.sqlite`;
		writeFileSync(join(backupDir, name), "");
		return name;
	});
	writeFileSync(join(backupDir, "manual.sqlite"), "");

	await openTestDatabase(dataDir, true);

	const files = readdirSync(backupDir);
	expect(files.filter((file) => file.startsWith("dbvision-"))).toHaveLength(5);
	expect(files.filter((file) => oldBackups.includes(file))).toEqual(
		oldBackups.slice(2),
	);
	expect(files).toContain("manual.sqlite");
});

it("refuses to overwrite a backup taken in the same millisecond", async () => {
	const dataDir = newDataDir();
	const previous = await seedPreviousDatabase(dataDir);
	vi.useFakeTimers({ toFake: ["Date"] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
	vi.setSystemTime(new Date("2030-01-02T03:04:05.006Z"));
	const backupDir = join(dataDir, "backups");
	mkdirSync(backupDir);
	const existing = join(
		backupDir,
		"dbvision-0000_notes-2030-01-02T03-04-05.006Z.sqlite",
	);
	writeFileSync(existing, "earlier backup");

	await expect(
		openDatabaseForStartup(dataDir, migrationsFolder(true)),
	).rejects.toThrow("Could not prepare a metadata database backup");

	expect(readFileSync(existing, "utf8")).toBe("earlier backup");
	expect(readdirSync(backupDir)).toEqual([basename(existing)]);
	expect(readNotes(previous.$client)).toEqual([{ id: 42 }]);
});

it("removes copies left by an interrupted run but keeps unrelated files", async () => {
	const dataDir = newDataDir();
	await seedPreviousDatabase(dataDir);
	const backupDir = join(dataDir, "backups");
	mkdirSync(backupDir);
	for (const name of [
		".backup-1234.tmp",
		".backup-1234.tmp-journal",
		".backup-notes.txt",
	])
		writeFileSync(join(backupDir, name), "");

	await openTestDatabase(dataDir, true);

	expect(readdirSync(backupDir)).toEqual([
		".backup-notes.txt",
		expect.stringMatching(/^dbvision-0000_notes-/),
	]);
});
