import type { SealedSecret } from "../../../crypto/secret-box.ts";
import type {
	PageRequest,
	TableRef,
} from "../../../target-databases/domain/port.ts";
import {
	type ExecutionLog,
	type ExecutionOperation,
	type ExecutionOutcome,
	type ExecutionScope,
	executionOrigin,
	type PageDetails,
	sqlEditorOrigin,
} from "../../domain/execution.ts";

const maxPayloadBytes = 8192;

export type ExecutionInput = ExecutionScope &
	ExecutionOutcome & {
		createdAt: Date;
		operation: ExecutionOperation;
		durationMs: number;
		statement?: string;
		page?: { table: TableRef; request: PageRequest };
	};

interface RecordExecutionDeps extends Pick<ExecutionLog, "insert"> {
	createId(): string;
	seal(statement: string): SealedSecret;
}

export function recordExecution(
	{ insert, seal, createId }: RecordExecutionDeps,
	{ clientId, statement, page, ...entry }: ExecutionInput,
): void {
	const origin = executionOrigin(entry.origin);
	let sealed: SealedSecret | null = null;
	let statementTruncated = false;
	if (
		origin === sqlEditorOrigin &&
		entry.operation === "execute" &&
		statement !== undefined
	) {
		// encodeInto never splits a code point at the byte limit.
		const { read } = new TextEncoder().encodeInto(
			statement,
			new Uint8Array(maxPayloadBytes),
		);
		sealed = seal(statement.slice(0, read));
		statementTruncated = read < statement.length;
	}
	const details: PageDetails | undefined =
		entry.operation === "readPage" && page
			? {
					schema: page.table.schema,
					table: page.table.name,
					orderBy:
						page.request.orderBy?.map(({ column, direction }) => ({
							column,
							direction,
						})) ?? [],
					filters:
						page.request.filters?.map(({ column, operator }) => ({
							column,
							operator,
						})) ?? [],
				}
			: undefined;
	const pageDetailsOmitted =
		details !== undefined &&
		Buffer.byteLength(JSON.stringify(details)) > maxPayloadBytes;
	insert({
		...entry,
		id: createId(),
		origin,
		mcpClientId: origin === "mcp" ? (clientId ?? null) : null,
		statement: sealed,
		statementTruncated,
		pageDetails: pageDetailsOmitted ? null : (details ?? null),
		pageDetailsOmitted,
	});
}
