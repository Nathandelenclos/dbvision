import type Database from "better-sqlite3";
import { llmKeyAssociatedData } from "./llm-key-context.ts";
import { rowAssociatedData } from "./row-context.ts";
import type { createSecretBox, SealedSecret } from "./secret-box.ts";

type SealedColumn = {
	table: string;
	column: string;
	skippable: boolean;
	idColumn?: string;
	associatedData?:
		| "row"
		| { column: string; encode: (id: string, value: string) => Buffer };
};

/**
 * Every column holding a `SealedSecret`. A test checks it against the schema.
 * A skippable column holds history (ADR-0015): a value no key opens stays untouched and is
 * counted. An unreadable value in any other column aborts the rotation.
 */
export const sealedColumns: readonly SealedColumn[] = [
	{ table: "connection", column: "password", skippable: false },
	{ table: "execution", column: "statement", skippable: true },
	{
		table: "chat_conversation",
		column: "title",
		skippable: true,
		associatedData: "row",
	},
	{
		table: "chat_message",
		column: "parts",
		skippable: true,
		associatedData: "row",
	},
	{
		table: "llm_settings",
		column: "api_key",
		skippable: false,
		idColumn: "user_id",
		associatedData: { column: "provider", encode: llmKeyAssociatedData },
	},
];

/** Rows read per query, so a large history never sits in memory at once. */
const pageSize = 500;

/** Re-encrypts all sealed metadata with the current key in one write transaction. */
export function resealSecrets(
	sqlite: Database.Database,
	box: ReturnType<typeof createSecretBox>,
): { resealed: number; skipped: number } {
	return sqlite
		.transaction(() => {
			let resealed = 0;
			let skipped = 0;
			for (const {
				table,
				column,
				skippable,
				idColumn = "id",
				associatedData,
			} of sealedColumns) {
				const context =
					associatedData && associatedData !== "row"
						? `, "${associatedData.column}" AS context`
						: "";
				const page = sqlite.prepare<
					[string, number],
					{ id: string; sealed: SealedSecret; context: string }
				>(
					`SELECT "${idColumn}" AS id, "${column}" AS sealed${context} FROM "${table}" WHERE "${column}" IS NOT NULL AND "${idColumn}" > ? ORDER BY "${idColumn}" LIMIT ?`,
				);
				const update = sqlite.prepare<[SealedSecret, string]>(
					`UPDATE "${table}" SET "${column}" = ? WHERE "${idColumn}" = ?`,
				);
				// Keyset paging: ids are never empty, so "" sorts before every row.
				let after = "";
				for (;;) {
					const rows = page.all(after, pageSize);
					for (const { id, sealed, context } of rows) {
						let rotated: SealedSecret;
						try {
							const aad =
								associatedData === "row"
									? rowAssociatedData(table, column, id)
									: associatedData?.encode(id, context);
							rotated = box.seal(box.open(sealed, aad), aad);
						} catch {
							if (skippable) {
								skipped++;
								continue;
							}
							throw new Error(
								`Could not re-seal ${table}.${column} for row ${JSON.stringify(id)}.`,
							);
						}
						resealed += update.run(rotated, id).changes;
					}
					const last = rows.at(-1);
					if (!last || rows.length < pageSize) break;
					after = last.id;
				}
			}
			return { resealed, skipped };
		})
		.immediate();
}
