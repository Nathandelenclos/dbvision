import type Database from "better-sqlite3";
import type { createSecretBox, SealedSecret } from "./secret-box.ts";

/** Every column holding a `SealedSecret`. A test checks it against the schema. */
export const sealedColumns = [{ table: "connection", column: "password" }];

/** Re-encrypts all sealed metadata with the current key in one write transaction. */
export function resealSecrets(
	sqlite: Database.Database,
	box: ReturnType<typeof createSecretBox>,
): number {
	return sqlite
		.transaction(() => {
			let count = 0;
			for (const { table, column } of sealedColumns) {
				const rows = sqlite
					.prepare<[], { id: string; sealed: SealedSecret }>(
						`SELECT id, "${column}" AS sealed FROM "${table}" WHERE "${column}" IS NOT NULL ORDER BY id`,
					)
					.all();
				const update = sqlite.prepare<[SealedSecret, string]>(
					`UPDATE "${table}" SET "${column}" = ? WHERE id = ?`,
				);
				for (const { id, sealed } of rows) {
					let rotated: SealedSecret;
					try {
						rotated = box.seal(box.open(sealed));
					} catch {
						throw new Error(
							`Could not re-seal ${table}.${column} for row ${JSON.stringify(id)}.`,
						);
					}
					count += update.run(rotated, id).changes;
				}
			}
			return count;
		})
		.immediate();
}
