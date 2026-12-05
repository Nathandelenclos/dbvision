import type {
	AiDataMode,
	DriverOrigin,
} from "../../connections/application/index.ts";
import type { ResultSet } from "../../target-databases/domain/port.ts";
import type {
	ConnectionSummary,
	TableDescription,
	TableSummary,
} from "../domain/tool.ts";

/** The verified caller. Only MCP calls carry a client ID (ADR-0014). */
type ToolActor = { readonly userId: string } & (
	| {
			readonly origin: Extract<DriverOrigin, "mcp">;
			readonly clientId?: string;
	  }
	| {
			readonly origin: Extract<DriverOrigin, "assistant" | "chat">;
			readonly clientId?: never;
	  }
);

type ConnectionScope = ToolActor & { readonly connectionId: string };
type TableScope = ConnectionScope & { schema: string; table: string };

/** For a connection-scoped read, undefined means the connection is unavailable to the actor. */
export interface ToolConnections {
	list(actor: ToolActor): Promise<ConnectionSummary[]>;
	aiDataMode(scope: ConnectionScope): Promise<AiDataMode | undefined>;
	listTables(scope: ConnectionScope): Promise<TableSummary[] | undefined>;
	/** Null means an accessible connection with no such table. */
	describeTable(
		scope: TableScope,
	): Promise<TableDescription | undefined | null>;
	sampleRows(
		scope: TableScope & { limit: number },
	): Promise<ResultSet | undefined>;
	runQuery(
		scope: ConnectionScope & { sql: string; maxRows: number },
	): Promise<ResultSet | undefined>;
}

export type ToolContext = ToolActor & { readonly connections: ToolConnections };
