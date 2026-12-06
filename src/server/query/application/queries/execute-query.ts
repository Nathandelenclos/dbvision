import type { OpenDriver } from "../../../connections/application/index.ts";
import type { ExecuteOptions } from "../../../target-databases/domain/port.ts";
import { type QueryCaps, uncappedQueries } from "../limits.ts";

type QueryRequest = Parameters<OpenDriver>[0] &
	ExecuteOptions & { sql: string };

export async function executeQuery(
	openDriver: OpenDriver,
	{ sql, maxRows, timeoutMs, ...scope }: QueryRequest,
	/** A monotonic clock in milliseconds, supplied by the composition root. */
	now: () => number,
	caps: QueryCaps = uncappedQueries,
) {
	// Refused before the driver opens: a saturated instance does no more database work.
	const release = caps.admit();
	if (!release) return { error: "too-many-queries" } as const;
	try {
		const driver = await openDriver(scope);
		if (!driver) return { error: "connection-not-found" } as const;

		const started = now();
		const result = await driver.execute(sql, {
			maxRows: Math.min(maxRows, caps.maxRows),
			timeoutMs: Math.min(timeoutMs, caps.timeoutMs),
		});
		return { ...caps.trim(result), durationMs: Math.round(now() - started) };
	} finally {
		release();
	}
}
