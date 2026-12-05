import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { openDatabase } from "./index.ts";
import { connection, execution, user } from "./schema.ts";

it("defaults saved connections to schema while preserving their execution log", () => {
	const dir = mkdtempSync(join(tmpdir(), "dbvision-ai-migration-"));
	onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
	const migrations = join(dir, "old-migrations");
	mkdirSync(join(migrations, "meta"), { recursive: true });
	const journal: { entries: { idx: number; tag: string }[] } = JSON.parse(
		readFileSync(
			new URL("../../../drizzle/meta/_journal.json", import.meta.url),
			"utf8",
		),
	);
	const entries = journal.entries.filter(({ idx }) => idx <= 3);
	for (const { tag } of entries)
		copyFileSync(
			new URL(`../../../drizzle/${tag}.sql`, import.meta.url),
			join(migrations, `${tag}.sql`),
		);
	writeFileSync(
		join(migrations, "meta", "_journal.json"),
		JSON.stringify({ ...journal, entries }),
	);

	const previous = openDatabase(dir, migrations);
	try {
		previous
			.insert(user)
			.values({ id: "owner", name: "Owner", email: "owner@example.com" })
			.run();
		previous.$client
			.prepare(
				"INSERT INTO connection (id, user_id, name, engine, file) VALUES (?, ?, ?, ?, ?)",
			)
			.run("db", "owner", "Shop", "sqlite", "shop.db");
		previous
			.insert(execution)
			.values({
				id: "query",
				userId: "owner",
				connectionId: "db",
				origin: "assistant",
				operation: "execute",
				createdAt: new Date(0),
				durationMs: 1,
				statementTruncated: false,
				pageDetailsOmitted: false,
				status: "ok",
			})
			.run();
	} finally {
		previous.$client.close();
	}

	const db = openDatabase(dir);
	try {
		expect(db.select().from(connection).all()).toMatchObject([
			{ id: "db", file: "shop.db", aiDataMode: "schema" },
		]);
		expect(db.select().from(execution).all()).toMatchObject([
			{ id: "query", connectionId: "db" },
		]);
		expect(() =>
			db.$client
				.prepare("UPDATE connection SET ai_data_mode = ? WHERE id = ?")
				.run("invalid", "db"),
		).toThrow(/CHECK constraint failed/);
	} finally {
		db.$client.close();
	}
});
