import { eq } from "drizzle-orm";
import { expect, it, onTestFinished } from "vitest";
import { openDatabase } from "../../db/index.ts";
import { connection, execution, user } from "../../db/schema.ts";
import { newDataDir } from "../../testing/app.ts";
import { createDrizzleExecutionLog } from "./drizzle-execution-log.ts";

function savedConnection() {
	const db = openDatabase(newDataDir());
	onTestFinished(() => {
		db.$client.close();
	});
	db.insert(user)
		.values({ id: "ada", name: "Ada", email: "ada@example.com" })
		.run();
	db.insert(connection)
		.values({ id: "shop", userId: "ada", name: "Shop", engine: "sqlite" })
		.run();
	const store = createDrizzleExecutionLog(db);
	function add(id: string, createdAt: Date) {
		store.insert({
			id,
			createdAt,
			userId: "ada",
			connectionId: "shop",
			origin: "explorer",
			operation: "introspect",
			mcpClientId: null,
			statement: null,
			statementTruncated: false,
			pageDetails: null,
			pageDetailsOmitted: false,
			durationMs: 1,
			status: "ok",
			errorCode: null,
			rowCount: null,
			truncated: null,
		});
	}
	return { db, store, add };
}

it("keeps in-retention entries and deletes at most the batch size", () => {
	const { db, store, add } = savedConnection();
	const cutoff = new Date(100);
	for (let index = 0; index < 501; index++)
		add(`expired-${index}`, new Date(index % 10));
	add("current", cutoff);

	expect(store.purgeBatchBefore(cutoff, 500)).toBe(500);
	expect(store.purgeBatchBefore(cutoff, 500)).toBe(1);
	expect(db.select({ id: execution.id }).from(execution).all()).toEqual([
		{ id: "current" },
	]);
});

it("deletes executions when their connection is removed", () => {
	const { db, add } = savedConnection();
	add("execution", new Date(0));
	db.delete(connection).where(eq(connection.id, "shop")).run();
	expect(db.select().from(execution).all()).toEqual([]);
});

it("deletes executions when their user is removed", () => {
	const { db, add } = savedConnection();
	add("execution", new Date(0));
	db.delete(user).where(eq(user.id, "ada")).run();
	expect(db.select().from(execution).all()).toEqual([]);
});
