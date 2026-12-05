import {
	type DatabaseDriver,
	DriverError,
	type ResultSet,
} from "../../target-databases/domain/port.ts";
import {
	type ExecutionOperation,
	type ExecutionOutcome,
	type ExecutionScope,
	executionOrigin,
} from "../domain/execution.ts";
import type { ExecutionInput } from "./commands/record-execution.ts";

class ExecutionAuditError extends Error {
	override readonly name = "ExecutionAuditError";
}

function resultStats(result: ResultSet) {
	return { rowCount: result.rows.length, truncated: result.truncated };
}

/** Audits calls on a saved connection with the actor and origin of this request. */
export function auditedDriver(
	driver: DatabaseDriver,
	{ userId, connectionId, origin, clientId }: ExecutionScope,
	record: (execution: ExecutionInput) => void,
): DatabaseDriver {
	const validOrigin = executionOrigin(origin);
	async function audit<T>(
		operation: ExecutionOperation,
		invoke: () => Promise<T>,
		payload: Pick<ExecutionInput, "statement" | "page"> = {},
		stats?: (result: T) => ReturnType<typeof resultStats>,
	): Promise<T> {
		const createdAt = new Date();
		const started = performance.now();
		function finish(outcome: ExecutionOutcome, driverErrorName?: string) {
			const durationMs = Math.round(performance.now() - started);
			try {
				record({
					userId,
					connectionId,
					origin: validOrigin,
					clientId,
					operation,
					createdAt,
					durationMs,
					...payload,
					...outcome,
				});
			} catch {
				const error = new ExecutionAuditError(
					"Could not record database execution.",
				);
				console.error("Execution log write failed", {
					errorName: error.name,
					...(driverErrorName && {
						driverErrorName,
						driverErrorCode: outcome.errorCode,
					}),
				});
				throw error;
			}
		}

		let result: T;
		try {
			result = await invoke();
		} catch (error) {
			const errorCode = error instanceof DriverError ? error.code : "other";
			const name =
				error instanceof DriverError
					? "DriverError"
					: error instanceof Error
						? "Error"
						: "NonError";
			finish(
				{ status: "error", errorCode, rowCount: null, truncated: null },
				name,
			);
			throw error;
		}
		const metrics = stats?.(result) ?? { rowCount: null, truncated: null };
		finish({ status: "ok", errorCode: null, ...metrics });
		return result;
	}

	return {
		execute: (statement, options) =>
			audit(
				"execute",
				() => driver.execute(statement, options),
				{ statement },
				resultStats,
			),
		readPage: (table, request, ...metadata) =>
			audit(
				"readPage",
				() => driver.readPage(table, request, ...metadata),
				{ page: { table, request } },
				resultStats,
			),
		introspect: () => audit("introspect", () => driver.introspect()),
		test: () => driver.test(),
		close: () => driver.close(),
	};
}
