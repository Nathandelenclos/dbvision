import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, assert, expect, it } from "vitest";
import { createDrizzleConversationRepository } from "../chat/infrastructure/drizzle-conversation-repository.ts";
import { openDatabase } from "../db/index.ts";
import { connection, execution, llmSettings, user } from "../db/schema.ts";
import { newDataDir, newSecret } from "../testing/app.ts";
import { llmKeyAssociatedData } from "./llm-key-context.ts";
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

it("re-seals an LLM key under its user and provider with the current master key", () => {
	const db = database();
	const previous = randomBytes(32);
	const current = randomBytes(32);
	const plaintext = "test-key-not-real";
	const aad = llmKeyAssociatedData("owner", "openai");
	const sealed = createSecretBox(previous).seal(plaintext, aad);
	db.insert(llmSettings)
		.values({
			userId: "owner",
			provider: "openai",
			model: "test-model",
			apiKey: sealed,
		})
		.run();

	expect(resealSecrets(db.$client, createSecretBox(current, previous))).toEqual(
		{
			resealed: 1,
			skipped: 0,
		},
	);

	const row = db.select().from(llmSettings).get();
	expect(row?.apiKey).toBeDefined();
	if (!row) throw new Error("Missing LLM settings");
	const box = createSecretBox(current);
	expect(box.open(row.apiKey, aad)).toBe(plaintext);
	expect(() =>
		box.open(row.apiKey, llmKeyAssociatedData("other", "openai")),
	).toThrow();
	expect(() =>
		box.open(row.apiKey, llmKeyAssociatedData("owner", "mistral")),
	).toThrow();
});

async function chatHistory(box: ReturnType<typeof createSecretBox>) {
	const db = database();
	const scope = {
		userId: "owner",
		connectionId: "connection-1",
		conversationId: "conversation-1",
	};
	db.insert(connection)
		.values({
			id: scope.connectionId,
			userId: scope.userId,
			name: "Connection",
			engine: "postgres",
		})
		.run();
	const history = createDrizzleConversationRepository(db, box);
	const message = {
		id: "message-1",
		role: "user" as const,
		parts: [{ type: "text" as const, text: "Show the data" }],
	};
	await history.create(scope, "Show the data");
	await history.appendTurn(scope, [message]);
	return { db, history, scope, message };
}

it("keeps chat history readable with only the new key after rotation", async () => {
	const previous = randomBytes(32);
	const current = randomBytes(32);
	const { db, history, scope, message } = await chatHistory(
		createSecretBox(previous),
	);

	expect(resealSecrets(db.$client, createSecretBox(current, previous))).toEqual(
		{
			resealed: 2,
			skipped: 0,
		},
	);

	const currentHistory = createDrizzleConversationRepository(
		db,
		createSecretBox(current),
	);
	expect(await currentHistory.find(scope)).toMatchObject({
		title: "Show the data",
		messages: [message],
	});
	expect(await history.find(scope)).toMatchObject({
		title: "Unreadable conversation",
		messages: [{ id: message.id, parts: [], unreadable: true }],
	});
});

it("leaves unreadable chat history untouched during rotation", async () => {
	const { db, scope, message } = await chatHistory(
		createSecretBox(randomBytes(32)),
	);
	const readTitle = db.$client.prepare<[string], { title: string }>(
		"SELECT title FROM chat_conversation WHERE id = ?",
	);
	const readParts = db.$client.prepare<[string], { parts: string }>(
		"SELECT parts FROM chat_message WHERE id = ?",
	);
	const lostTitle = readTitle.get(scope.conversationId);
	const lostParts = readParts.get(message.id);
	assert(lostTitle && lostParts);

	expect(
		resealSecrets(
			db.$client,
			createSecretBox(randomBytes(32), randomBytes(32)),
		),
	).toEqual({ resealed: 0, skipped: 2 });
	expect(readTitle.get(scope.conversationId)).toEqual(lostTitle);
	expect(readParts.get(message.id)).toEqual(lostParts);
});

it("rolls back earlier writes when an LLM key cannot be opened", () => {
	const db = database();
	const previous = randomBytes(32);
	const box = createSecretBox(previous);
	const password = box.seal("test-password-not-real");
	const apiKey = box.seal(
		"test-key-not-real",
		llmKeyAssociatedData("owner", "mistral"),
	);
	db.insert(connection)
		.values({
			id: "shop",
			userId: "owner",
			name: "Shop",
			engine: "postgres",
			password,
		})
		.run();
	db.insert(llmSettings)
		.values({
			userId: "owner",
			provider: "openai",
			model: "test-model",
			apiKey,
		})
		.run();

	expect(() =>
		resealSecrets(db.$client, createSecretBox(randomBytes(32), previous)),
	).toThrow('Could not re-seal llm_settings.api_key for row "owner".');
	expect(db.select().from(connection).get()?.password).toBe(password);
	expect(db.select().from(llmSettings).get()?.apiKey).toBe(apiKey);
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
