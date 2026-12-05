import type Database from "better-sqlite3";
import type { createSecretBox, SealedSecret } from "./secret-box.ts";

/**
 * Every column holding a `SealedSecret`. A test checks it against the schema.
 * A skippable column holds history (ADR-0015): a value no key opens stays untouched and is
 * counted. An unreadable value in any other column aborts the rotation.
 */
export const sealedColumns = [
	{ table: "connection", column: "password", skippable: false },
	{ table: "execution", column: "statement", skippable: true },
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
			for (const { table, column, skippable } of sealedColumns) {
				const page = sqlite.prepare<
					[string, number],
					{ id: string; sealed: SealedSecret }
				>(
					`SELECT id, "${column}" AS sealed FROM "${table}" WHERE "${column}" IS NOT NULL AND id > ? ORDER BY id LIMIT ?`,
				);
				const update = sqlite.prepare<[SealedSecret, string]>(
					`UPDATE "${table}" SET "${column}" = ? WHERE id = ?`,
				);
				// Keyset paging: ids are never empty, so "" sorts before every row.
				let after = "";
				for (;;) {
					const rows = page.all(after, pageSize);
					for (const { id, sealed } of rows) {
						let rotated: SealedSecret;
						try {
							rotated = box.seal(box.open(sealed));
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
