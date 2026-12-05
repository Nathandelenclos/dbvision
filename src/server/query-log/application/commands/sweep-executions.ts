import type { ExecutionLog } from "../../domain/execution.ts";

const batchSize = 500;

export async function sweepExecutions(
	purgeBatchBefore: ExecutionLog["purgeBatchBefore"],
	cutoff: Date,
	yieldBetweenBatches: () => Promise<void>,
): Promise<void> {
	while (purgeBatchBefore(cutoff, batchSize) === batchSize) {
		await yieldBetweenBatches();
	}
}
