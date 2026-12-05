export interface ConnectionSummary {
	id: string;
	name: string;
	engine: string;
}

export interface TableSummary {
	schema: string;
	name: string;
	kind: "base table" | "view";
}

export interface TableDescription {
	columns: {
		name: string;
		type: string;
		nullable: boolean;
		default: string | null;
	}[];
	primaryKey: string[];
	indexes: { name: string; columns: string[]; unique: boolean }[];
	foreignKeys: {
		name: string;
		columns: string[];
		references: { schema: string; table: string; columns: string[] };
	}[];
}

/** The verified caller. Only MCP calls carry a client ID (ADR-0014). */
export type ToolActor =
	| {
			readonly userId: string;
			readonly origin: "mcp";
			readonly clientId?: string;
	  }
	| {
			readonly userId: string;
			readonly origin: "assistant";
			readonly clientId?: never;
	  };

type ConnectionScope = ToolActor & { readonly connectionId: string };

export interface ToolConnections {
	list(actor: ToolActor): Promise<ConnectionSummary[]>;
	/** Undefined means the connection is unavailable to this actor. */
	listTables(scope: ConnectionScope): Promise<TableSummary[] | undefined>;
	/** Undefined means no accessible connection; null means no such table. */
	describeTable(
		scope: ConnectionScope & { schema: string; table: string },
	): Promise<TableDescription | undefined | null>;
}

export type ToolContext = ToolActor & {
	readonly connections: ToolConnections;
};

export type ToolFailure<Code extends string> = {
	readonly ok: false;
	readonly error: { readonly code: Code; readonly message: string };
};

export type ToolResult<Value, Code extends string> =
	| { readonly ok: true; readonly value: Value }
	| ToolFailure<Code>;

export interface Tool<Schema, Value, Code extends string> {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: Schema;
	execute(
		input: unknown,
		context: ToolContext,
	): Promise<ToolResult<Value, Code>>;
}
