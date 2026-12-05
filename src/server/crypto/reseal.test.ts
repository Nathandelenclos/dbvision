import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { openDatabase } from "../db/index.ts";
import { connection, execution, user } from "../db/schema.ts";
import { newDataDir, newSecret } from "../testing/app.ts";
import { resealSecrets, sealedColumns } from "./reseal.ts";
import { createSecretBox, type SealedSecret } from "./secret-box.ts";

const opened: ReturnType<typeof openDatabase>[] = [];

afterEach(() => {
	for (const db of opened.splice(0)) db.$client.close();
});

function database() {
	const db = openDatabase(newDataDir());
	opened.push(db);
	db.insert(user)
		.values({ id: "owner", name: "Owner", email: "owner@example.test" })
		.run();
	return db;
}

it("lists every sealed column of the schema, so a new one cannot stay under the old key", () => {
	const schema = readFileSync(
		new URL("../db/schema.ts", import.meta.url),
		"utf8",
	);
	const found = [
		...schema.matchAll(/text\("(\w+)"\)\.\$type<SealedSecret>\(\)/g),
	].map((match) => {
		const before = schema.slice(0, match.index);
		const table = [...before.matchAll(/sqliteTable\(\s*"(\w+)"/g)].at(-1)?.[1];
		return `${table}.${match[1]}`;
	});

	expect(found.length).toBeGreaterThan(0);
	expect(sealedColumns.map((c) => `${c.table}.${c.column}`).sort()).toEqual(
		found.sort(),
	);
});

it("names the row but never the sealed value or its plaintext when neither key opens it", () => {
	const db = database();
	const plaintext = newSecret();
	const sealed = createSecretBox(randomBytes(32)).seal(plaintext);
	db.insert(connection)
		.values({
			id: "connection-1",
			userId: "owner",
			name: "Connection",
			engine: "postgres",
			password: sealed,
			updatedAt: new Date(0),
		})
		.run();
	const box = createSecretBox(randomBytes(32), randomBytes(32));

	let message = "";
	try {
		resealSecrets(db.$client, box);
	} catch (error) {
		message = (error as Error).message;
	}

	expect(message).toMatch(/connection\.password.*connection-1/);
	expect(message.includes(sealed)).toBe(false);
	expect(message.includes(plaintext)).toBe(false);
});

it("re-seals every execution statement across pages and leaves unreadable ones untouched", () => {
	const db = database();
	const currentKey = randomBytes(32);
	const previousKey = randomBytes(32);
	const previous = createSecretBox(previousKey);
	const lost = createSecretBox(randomBytes(32)).seal("SELECT 'lost'");
	const statements: (SealedSecret | null)[] = [
		...Array.from({ length: 501 }, (_, index) =>
			previous.seal(`SELECT ${index}`),
		),
		lost,
		null,
	];
	db.insert(connection)
		.values({ id: "shop", userId: "owner", name: "Shop", engine: "sqlite" })
		.run();
	db.insert(execution)
		.values(
			statements.map((statement, index) => ({
				id: `execution-${String(index).padStart(4, "0")}`,
				createdAt: new Date(0),
				userId: "owner",
				connectionId: "shop",
				origin: "sql-editor" as const,
				operation: "execute" as const,
				statement,
				statementTruncated: false,
				pageDetailsOmitted: false,
				durationMs: 1,
				status: "ok" as const,
			})),
		)
		.run();

	const outcome = resealSecrets(
		db.$client,
		createSecretBox(currentKey, previousKey),
	);

	expect(outcome).toEqual({ resealed: 501, skipped: 1 });
	const current = createSecretBox(currentKey);
	const rows = db.select().from(execution).orderBy(execution.id).all();
	expect(
		rows
			.slice(0, 501)
			.map(({ statement }) => statement && current.open(statement)),
	).toEqual(Array.from({ length: 501 }, (_, index) => `SELECT ${index}`));
	expect(rows.slice(501).map(({ statement }) => statement)).toEqual([
		lost,
		null,
	]);
});
