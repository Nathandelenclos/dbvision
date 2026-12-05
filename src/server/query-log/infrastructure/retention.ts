import { setImmediate } from "node:timers/promises";
import { sweepExecutions } from "../application/commands/sweep-executions.ts";
import type { ExecutionLog } from "../domain/execution.ts";

const dayMs = 86_400_000;
const defaultDays = 30;

export function executionLogDays(input: string | undefined): number {
	if (input === undefined) return defaultDays;
	const days = Number(input);
	if (!/^\d+$/.test(input) || days < 1 || days > 3650) {
		throw new Error(
			"DBVISION_EXECUTION_LOG_DAYS must be an integer from 1 to 3650.",
		);
	}
	return days;
}

export function executionLogCutoff(days = defaultDays): Date {
	return new Date(Date.now() - days * dayMs);
}

export function startExecutionRetention(
	purgeBatchBefore: ExecutionLog["purgeBatchBefore"],
	days: number,
): void {
	let running = false;
	async function sweep() {
		if (running) return;
		running = true;
		try {
			await sweepExecutions(
				purgeBatchBefore,
				executionLogCutoff(days),
				setImmediate,
			);
		} catch {
			console.error("Execution log retention sweep failed");
		} finally {
			running = false;
		}
	}
	void sweep();
	setInterval(() => void sweep(), dayMs).unref();
}
