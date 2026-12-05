import { inArray, lt } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import { execution } from "../../db/schema.ts";
import type { ExecutionLog } from "../domain/execution.ts";

export function createDrizzleExecutionLog(db: MetadataDatabase): ExecutionLog {
	return {
		insert(record) {
			db.insert(execution).values(record).run();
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
