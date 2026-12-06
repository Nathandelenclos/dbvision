import {
	type ChartSpec,
	chartSpecSchema,
	checkColumns,
	MAX_CHART_ROWS,
} from "../../../../shared/charts/spec.ts";
import type {
	ConnectionViews,
	OpenDriver,
} from "../../../connections/application/index.ts";
import type { RequireFeature } from "../../../demo/application/index.ts";
import { queryLimits } from "../../../query/application/index.ts";
import type {
	DatabaseDriver,
	DatabaseStructure,
	Engine,
	ExecuteOptions,
	ResultSet,
	TableRef,
} from "../../../target-databases/domain/port.ts";
import {
	dataResult,
	maxSampleRows,
	toLlmView,
} from "../../../tools/application/index.ts";
import { type ChartRole, chartKey, chartRole } from "../../domain/chart-fit.ts";

export type ChartSource =
	| ({ type: "table" } & TableRef)
	| ({ type: "query"; sql: string } & ExecuteOptions);

export type ProposeCharts = (input: {
	columns: readonly { name: string; type: string; role: ChartRole }[];
	rows?: ResultSet["rows"];
}) => Promise<readonly unknown[] | { error: "chart-suggestion-failed" }>;

export interface ChartSuggestionDeps {
	findConnection: ConnectionViews["get"];
	/** Opens the driver for a SQL source, which skips the catalog. */
	openDriver: OpenDriver;
	/** The cached catalog and its driver, to check a table exists before any SQL names it. */
	getStructureWithDriver(scope: {
		userId: string;
		connectionId: string;
	}): Promise<
		| {
				structure: DatabaseStructure;
				driver: Pick<DatabaseDriver, "execute">;
		  }
		| undefined
	>;
	selectTable(engine: Engine, table: TableRef): string;
	getProposer(userId: string): ProposeCharts | undefined;
	/** Refuses the suggestion on a public demo, before it does anything (ADR-0019). */
	requireFeature: RequireFeature;
}

type ChartSuggestions =
	| {
			result: ResultSet;
			refreshed: boolean;
			suggestions: ChartSpec[];
			explanation?: string;
	  }
	| {
			error:
				| "connection-not-found"
				| "table-not-found"
				| "llm-not-configured"
				| "chart-suggestion-failed";
	  };

function clamp(value: number, { min, max }: { min: number; max: number }) {
	return Math.min(max, Math.max(min, value));
}

function remapColumns(
	spec: ChartSpec,
	name: (column: string) => string,
): ChartSpec {
	switch (spec.type) {
		case "kpi":
			return { ...spec, value: name(spec.value) };
		case "pie":
			return {
				...spec,
				category: name(spec.category),
				value: name(spec.value),
			};
		case "scatter":
			return {
				...spec,
				x: name(spec.x),
				y: name(spec.y),
				series: spec.series && name(spec.series),
			};
		default:
			return {
				...spec,
				x: name(spec.x),
				y: spec.y.map(name),
				series: spec.series && name(spec.series),
			};
	}
}

export async function suggestCharts(
	deps: ChartSuggestionDeps,
	{
		source,
		userId,
		connectionId,
	}: { source: ChartSource; userId: string; connectionId: string },
): Promise<ChartSuggestions> {
	deps.requireFeature("ai");
	const connection = await deps.findConnection(userId, connectionId);
	if (!connection) return { error: "connection-not-found" } as const;

	const propose = deps.getProposer(userId);
	if (!propose) return { error: "llm-not-configured" } as const;

	const refreshed = source.type === "query";
	let sql: string;
	let driver: Pick<DatabaseDriver, "execute"> | undefined;
	if (source.type === "query") {
		sql = source.sql;
		driver = await deps.openDriver({
			userId,
			connectionId,
			origin: "sql-editor",
		});
	} else {
		// Only a table the catalog lists reaches the SQL builder.
		const target = await deps.getStructureWithDriver({ userId, connectionId });
		const listed = target?.structure.schemas
			.find(({ name }) => name === source.schema)
			?.tables.some(({ name }) => name === source.name);
		if (target && !listed) return { error: "table-not-found" } as const;
		sql = deps.selectTable(connection.engine, source);
		driver = target?.driver;
	}
	if (!driver) return { error: "connection-not-found" } as const;
	const maxRows = refreshed
		? Math.min(MAX_CHART_ROWS, clamp(source.maxRows, queryLimits.maxRows))
		: MAX_CHART_ROWS;
	const timeoutMs = refreshed
		? clamp(source.timeoutMs, queryLimits.timeoutMs)
		: queryLimits.timeoutMs.default;

	const read = await driver.execute(sql, { maxRows, timeoutMs });
	const result =
		read.rows.length <= maxRows
			? read
			: { ...read, rows: read.rows.slice(0, maxRows), truncated: true };
	const suggestions: ChartSpec[] = [];
	if (result.rows.length === 0)
		return {
			result,
			refreshed,
			suggestions,
			explanation: "The source returned no rows.",
		};

	// A mode can change while a query is running. Honor either schema-only decision.
	const current = await deps.findConnection(userId, connectionId);
	if (!current) return { error: "connection-not-found" } as const;
	const mode =
		connection.aiDataMode === "schema" ? "schema" : current.aiDataMode;
	const view = toLlmView(
		"run_query",
		mode === "schema"
			? { ok: true, value: result }
			: dataResult(result, maxSampleRows),
		mode,
	);
	if (!view.ok) throw new Error("Could not project the chart dataset.");

	// Drivers may name an unaliased query column after its SQL expression or literal.
	const columns = view.value.columns.map(({ name, type, kind }, index) => ({
		name: refreshed && mode === "schema" ? `column_${index + 1}` : name,
		type,
		role: chartRole(kind),
	}));
	const proposed = await propose({
		columns,
		...("rows" in view.value && { rows: view.value.rows }),
	});
	if ("error" in proposed) return proposed;

	const names = new Map(
		columns.map(({ name }, index) => [
			name,
			result.columns[index]?.name ?? name,
		]),
	);
	const roles = new Map<string, ChartRole | undefined>();
	for (const { name, kind } of result.columns)
		roles.set(name, roles.has(name) ? undefined : chartRole(kind));
	const keys = new Set<string>();
	for (const candidate of proposed) {
		if (
			typeof candidate !== "object" ||
			candidate === null ||
			Object.hasOwn(candidate, "sql")
		)
			continue;
		const parsed = chartSpecSchema.safeParse({ ...candidate, sql });
		if (!parsed.success || checkColumns(parsed.data, columns)) continue;
		const spec = remapColumns(parsed.data, (name) => names.get(name) ?? name);
		const key = chartKey(spec, (name) => roles.get(name));
		if (!key || keys.has(key)) continue;
		keys.add(key);
		suggestions.push(spec);
		if (suggestions.length === 5) break;
	}

	return {
		result,
		refreshed,
		suggestions,
		...(suggestions.length === 0 && {
			explanation: "No chart fits the available columns.",
		}),
	};
}
