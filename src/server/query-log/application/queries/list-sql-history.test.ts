import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createSecretBox } from "../../../crypto/secret-box.ts";
import { everyFeature } from "../../../demo/application/index.ts";
import { listSqlHistory, type SqlHistoryRecord } from "./list-sql-history.ts";

it("opens only the returned page and preserves incomplete and unreadable entries", () => {
	const box = createSecretBox(randomBytes(32));
	const foreignBox = createSecretBox(randomBytes(32));
	const open = vi.fn(box.open);
	const createdAt = new Date("2026-12-05T12:00:00Z");
	const base = { createdAt, durationMs: 2, status: "ok", rowCount: 1 } as const;
	const records: SqlHistoryRecord[] = [
		{
			...base,
			id: "4",
			statement: box.seal("SELECT 1"),
			statementTruncated: false,
		},
		{
			...base,
			id: "3",
			statement: box.seal("SELECT "),
			statementTruncated: true,
		},
		{
			...base,
			id: "2",
			statement: foreignBox.seal("SELECT 2"),
			statementTruncated: false,
		},
		{ ...base, id: "1", statement: null, statementTruncated: false },
	];
	const readSqlHistory = vi.fn(() => records);
	const cutoff = new Date("2026-11-05T12:00:00Z");
	const before = { id: "5", createdAt };
	const page = listSqlHistory(
		{
			readSqlHistory,
			open,
			cutoff: () => cutoff,
			requireFeature: everyFeature,
		},
		{ userId: "ada", connectionId: "shop", limit: 3, before },
	);

	expect(readSqlHistory).toHaveBeenCalledExactlyOnceWith({
		userId: "ada",
		connectionId: "shop",
		limit: 4,
		before,
		cutoff,
	});
	expect(page.entries).toEqual([
		{ ...base, id: "4", statement: { state: "complete", text: "SELECT 1" } },
		{ ...base, id: "3", statement: { state: "truncated", text: "SELECT " } },
		{ ...base, id: "2", statement: { state: "unreadable" } },
	]);
	expect(page.nextCursor).toEqual({ createdAt, id: "2" });
	expect(open).toHaveBeenCalledTimes(3);
});

it("marks absent statements unreadable and ends the last page", () => {
	const readSqlHistory = vi.fn((): SqlHistoryRecord[] => [
		{
			id: "1",
			createdAt: new Date(),
			status: "error",
			durationMs: 1,
			rowCount: null,
			statement: null,
			statementTruncated: false,
		},
	]);
	const open = vi.fn();
	const page = listSqlHistory(
		{
			readSqlHistory,
			open,
			cutoff: () => new Date(0),
			requireFeature: everyFeature,
		},
		{ userId: "ada", connectionId: "shop", limit: 1 },
	);
	expect(page.entries[0]?.statement).toEqual({ state: "unreadable" });
	expect(page.nextCursor).toBeNull();
	expect(open).not.toHaveBeenCalled();
});
