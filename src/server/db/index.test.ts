import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./index.ts";

const dirs: string[] = [];

function tempDir() {
	const dir = mkdtempSync(join(tmpdir(), "dbvision-db-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

describe("openDatabase", () => {
	it("creates the database in the data directory and applies the migrations", () => {
		const dataDir = join(tempDir(), "data");

		const db = openDatabase(dataDir);

		const tables = db.$client
			.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name",
			)
			.pluck()
			.all();
		expect(tables).toEqual(["account", "session", "user", "verification"]);
		expect(db.$client.name).toBe(join(dataDir, "dbvision.db"));
		db.$client.close();
	});

	it("enables WAL mode and foreign keys", () => {
		const db = openDatabase(tempDir());

		expect(db.$client.pragma("journal_mode", { simple: true })).toBe("wal");
		expect(db.$client.pragma("foreign_keys", { simple: true })).toBe(1);
		db.$client.close();
	});

	it("applies migrations once across restarts", () => {
		const dataDir = tempDir();
		openDatabase(dataDir).$client.close();

		const db = openDatabase(dataDir);

		const applied = db.$client
			.prepare("SELECT count(*) FROM __drizzle_migrations")
			.pluck()
			.get();
		expect(applied).toBe(1);
		db.$client.close();
	});

	it("fails when a migration fails", () => {
		const migrations = tempDir();
		mkdirSync(join(migrations, "meta"));
		writeFileSync(
			join(migrations, "meta", "_journal.json"),
			JSON.stringify({
				version: "7",
				dialect: "sqlite",
				entries: [
					{
						idx: 0,
						version: "6",
						when: 1,
						tag: "0000_broken",
						breakpoints: true,
					},
				],
			}),
		);
		writeFileSync(join(migrations, "0000_broken.sql"), "CREATE TABLE broken (");

		expect(() => openDatabase(tempDir(), migrations)).toThrow();
	});
});
