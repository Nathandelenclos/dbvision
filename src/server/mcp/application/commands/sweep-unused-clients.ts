const batchSize = 500;

/** Deletes up to `limit` clients created before `cutoff` that never completed an authorization, and returns how many. */
export type PurgeUnusedClients = (cutoff: Date, limit: number) => number;

export async function sweepUnusedClients(
	purgeBatchBefore: PurgeUnusedClients,
	cutoff: Date,
	yieldBetweenBatches: () => Promise<void>,
): Promise<void> {
	while (purgeBatchBefore(cutoff, batchSize) === batchSize) {
		await yieldBetweenBatches();
	}
}
