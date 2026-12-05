import type { OpenDriver } from "../../../connections/application/index.ts";
import type { ExecuteOptions } from "../../../target-databases/domain/port.ts";

type QueryRequest = Parameters<OpenDriver>[0] &
	ExecuteOptions & { sql: string };

export async function executeQuery(
	openDriver: OpenDriver,
	{ sql, maxRows, timeoutMs, ...scope }: QueryRequest,
	/** A monotonic clock in milliseconds, supplied by the composition root. */
	now: () => number,
) {
	const driver = await openDriver(scope);
	if (!driver) return { error: "connection-not-found" } as const;

	const started = now();
	const result = await driver.execute(sql, { maxRows, timeoutMs });
	return { ...result, durationMs: Math.round(now() - started) };
}
