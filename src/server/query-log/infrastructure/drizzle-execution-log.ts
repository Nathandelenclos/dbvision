import { and, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import { connection, execution } from "../../db/schema.ts";
import type { ReadSqlHistory } from "../application/queries/list-sql-history.ts";
import { type ExecutionLog, sqlEditorOrigin } from "../domain/execution.ts";

export function createDrizzleExecutionLog(
	db: MetadataDatabase,
): ExecutionLog & { readSqlHistory: ReadSqlHistory } {
	return {
		insert(record) {
			db.insert(execution).values(record).run();
		},
		readSqlHistory({ userId, connectionId, cutoff, limit, before }) {
			return db
				.select({
					id: execution.id,
					createdAt: execution.createdAt,
					status: execution.status,
					durationMs: execution.durationMs,
					rowCount: execution.rowCount,
					statement: execution.statement,
					statementTruncated: execution.statementTruncated,
				})
				.from(execution)
				.innerJoin(
					connection,
					and(
						eq(connection.id, execution.connectionId),
						eq(connection.userId, userId),
					),
				)
				.where(
					and(
						eq(execution.userId, userId),
						eq(execution.connectionId, connectionId),
						eq(execution.origin, sqlEditorOrigin),
						eq(execution.operation, "execute"),
						gte(execution.createdAt, cutoff),
						before &&
							or(
								lt(execution.createdAt, before.createdAt),
								and(
									eq(execution.createdAt, before.createdAt),
									lt(execution.id, before.id),
								),
							),
					),
				)
				.orderBy(desc(execution.createdAt), desc(execution.id))
				.limit(limit)
				.all();
		},
		purgeBatchBefore(cutoff, limit) {
			const expired = db
				.select({ id: execution.id })
				.from(execution)
				.where(lt(execution.createdAt, cutoff))
				.orderBy(execution.createdAt, execution.id)
				.limit(limit);
			return db.delete(execution).where(inArray(execution.id, expired)).run()
				.changes;
		},
	};
}
