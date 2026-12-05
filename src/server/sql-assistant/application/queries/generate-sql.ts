import type { StructureQueries } from "../../../structure/application/index.ts";
import type { Engine } from "../../../target-databases/domain/port.ts";
import { selectSchemaContext } from "../../domain/schema-context.ts";

type ConnectionScope = { userId: string; connectionId: string };

export type GenerateSql = (input: {
	engine: Engine;
	request: string;
	schema: ReturnType<typeof selectSchemaContext>;
}) => Promise<
	| { sql: string; explanation: string }
	| { error: "invalid-generated-sql" | "sql-generation-failed" }
>;

export interface SqlGenerationDeps extends StructureQueries {
	findConnectionEngine(scope: ConnectionScope): Promise<Engine | undefined>;
	getGenerator(userId: string): GenerateSql | undefined;
}

export async function generateSql(
	deps: SqlGenerationDeps,
	{ request, ...scope }: ConnectionScope & { request: string },
) {
	const engine = await deps.findConnectionEngine(scope);
	if (!engine) return { error: "connection-not-found" } as const;

	const generate = deps.getGenerator(scope.userId);
	if (!generate) return { error: "llm-not-configured" } as const;

	const catalog = await deps.getStructure(scope);
	if (!catalog) return { error: "connection-not-found" } as const;

	return generate({
		engine,
		request,
		schema: selectSchemaContext(request, catalog.schemas),
	});
}
