import { z } from "zod";
import type { ResultSet } from "../../target-databases/domain/port.ts";

export const queryLimits = {
	maxRows: { min: 1, max: 10_000, default: 1000 },
	timeoutMs: { min: 1000, max: 300_000, default: 30_000 },
	/** Largest accepted request body, so a statement cannot be megabytes of text. */
	bodyBytes: 1024 * 1024,
} as const;

export const sqlStatementSchema = z
	.string()
	.max(queryLimits.bodyBytes)
	.refine((sql) => sql.trim().length > 0 && !sql.includes("\0"));

/** What an instance adds to the limits a request asks for. A public demo caps all of it (ADR-0019). */
export interface QueryCaps {
	readonly maxRows: number;
	readonly timeoutMs: number;
	/** Takes a place among the statements running at once and returns how to free it, or undefined when none is left. */
	admit(): (() => void) | undefined;
	/** Cuts a result down to the size the instance returns. */
	trim(result: ResultSet): ResultSet;
}

/** A regular instance: the request's own limits apply. */
export const uncappedQueries: QueryCaps = {
	maxRows: Number.POSITIVE_INFINITY,
	timeoutMs: Number.POSITIVE_INFINITY,
	admit: () => () => {},
	trim: (result) => result,
};

/** Caps shared by every request of the instance, so `concurrency` counts all users together. */
export function cappedQueries({
	concurrency,
	...caps
}: Pick<QueryCaps, "maxRows" | "timeoutMs" | "trim"> & {
	concurrency: number;
}): QueryCaps {
	let running = 0;
	return {
		...caps,
		admit() {
			if (running >= concurrency) return undefined;
			running++;
			let held = true;
			return () => {
				if (held) running--;
				held = false;
			};
		},
	};
}
