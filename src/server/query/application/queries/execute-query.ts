import type { OpenDriver } from "../../../connections/application/index.ts";
import type { ExecuteOptions } from "../../../target-databases/domain/port.ts";

type QueryRequest = Pick<Parameters<OpenDriver>[0], "userId" | "connectionId"> &
	ExecuteOptions & { sql: string };

export async function executeQuery(
	openDriver: OpenDriver,
	{ userId, connectionId, sql, maxRows, timeoutMs }: QueryRequest,
	/** A monotonic clock in milliseconds, supplied by the composition root. */
	now: () => number,
) {
	const driver = await openDriver({
		userId,
		connectionId,
		origin: "sql-editor",
	});
	if (!driver) return { error: "connection-not-found" } as const;

	const started = now();
	const result = await driver.execute(sql, { maxRows, timeoutMs });
	return { ...result, durationMs: Math.round(now() - started) };
}
