import type { ExecutionRecord } from "../../domain/execution.ts";

export type SqlHistoryRecord = Pick<
	ExecutionRecord,
	| "id"
	| "createdAt"
	| "durationMs"
	| "status"
	| "rowCount"
	| "statement"
	| "statementTruncated"
>;

type HistoryCursor = Pick<SqlHistoryRecord, "id" | "createdAt">;
interface HistoryRequest {
	userId: string;
	connectionId: string;
	limit: number;
	before?: HistoryCursor;
}

export type ReadSqlHistory = (
	request: HistoryRequest & { cutoff: Date },
) => SqlHistoryRecord[];

interface SqlHistoryDeps {
	readSqlHistory: ReadSqlHistory;
	open: (sealed: NonNullable<SqlHistoryRecord["statement"]>) => string;
	cutoff: () => Date;
}

type Statement =
	| { state: "complete" | "truncated"; text: string }
	| { state: "unreadable" };

export function listSqlHistory(
	{ readSqlHistory, open, cutoff }: SqlHistoryDeps,
	request: HistoryRequest,
) {
	const { limit } = request;
	const rows = readSqlHistory({
		...request,
		cutoff: cutoff(),
		limit: limit + 1,
	});
	const entries = rows
		.slice(0, limit)
		.map(({ statement: sealed, statementTruncated, ...entry }) => {
			let statement: Statement = { state: "unreadable" };
			if (sealed !== null) {
				try {
					statement = {
						state: statementTruncated ? "truncated" : "complete",
						text: open(sealed),
					};
				} catch {
					// A corrupt value or unavailable key only affects this statement.
				}
			}
			return { ...entry, statement };
		});
	const last = entries.at(-1);
	return {
		entries,
		nextCursor:
			rows.length > limit && last
				? { id: last.id, createdAt: last.createdAt }
				: null,
	};
}
