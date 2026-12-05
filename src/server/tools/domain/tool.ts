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

export type ToolFailure<Code extends string> = {
	readonly ok: false;
	readonly error: { readonly code: Code; readonly message: string };
};

export type ToolResult<Value, Code extends string> =
	| { readonly ok: true; readonly value: Value }
	| ToolFailure<Code>;
