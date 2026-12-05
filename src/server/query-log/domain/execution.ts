import type { SealedSecret } from "../../crypto/secret-box.ts";

export const sqlEditorOrigin = "sql-editor";
const origins = [
	"explorer",
	sqlEditorOrigin,
	"mcp",
	"assistant",
	"chat",
] as const;
export type ExecutionOrigin = (typeof origins)[number];

export function executionOrigin(value: string): ExecutionOrigin {
	const origin = origins.find((origin) => origin === value);
	if (!origin) throw new Error("Invalid execution origin");
	return origin;
}

export interface ExecutionScope {
	readonly userId: string;
	readonly connectionId: string;
	readonly origin: ExecutionOrigin;
	readonly clientId?: string;
}

export type ExecutionOperation = "execute" | "readPage" | "introspect";
export type ExecutionOutcome =
	| {
			status: "ok";
			errorCode: null;
			rowCount: number | null;
			truncated: boolean | null;
	  }
	| { status: "error"; errorCode: string; rowCount: null; truncated: null };

export interface PageDetails {
	schema: string;
	table: string;
	orderBy: { column: string; direction: "asc" | "desc" }[];
	filters: { column: string; operator: string }[];
}

export type ExecutionRecord = ExecutionOutcome & {
	id: string;
	createdAt: Date;
	userId: string;
	connectionId: string;
	origin: ExecutionOrigin;
	mcpClientId: string | null;
	operation: ExecutionOperation;
	statement: SealedSecret | null;
	statementTruncated: boolean;
	pageDetails: PageDetails | null;
	pageDetailsOmitted: boolean;
	durationMs: number;
};

export interface ExecutionLog {
	insert(execution: ExecutionRecord): void;
	purgeBatchBefore(cutoff: Date, limit: number): number;
}
