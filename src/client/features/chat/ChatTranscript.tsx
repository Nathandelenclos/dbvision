import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { type ReactNode, useMemo } from "react";
import { z } from "zod";
import {
	chartSpecSchema,
	checkColumns,
	MAX_CHART_ROWS,
} from "../../../shared/charts/spec.ts";
import { Chart } from "../charts/index.ts";
import { ResultGrid } from "../rows/index.ts";
import type { Conversation } from "./api.ts";

const tabularOutput = z.object({
	value: z.object({
		columns: z.array(
			z.object({
				name: z.string(),
				kind: z.enum([
					"number",
					"bigint",
					"decimal",
					"text",
					"boolean",
					"date",
					"datetime",
					"time",
					"json",
					"binary",
					"uuid",
					"other",
				]),
			}),
		),
		rows: z.array(z.array(z.json())),
		truncated: z.boolean(),
	}),
});
const chartOutput = z.object({
	value: tabularOutput.shape.value.extend({
		spec: chartSpecSchema,
		rows: z.array(z.array(z.json())).max(MAX_CHART_ROWS),
	}),
});

type StoredMessage = Conversation["messages"][number];
type ToolSummary = Extract<StoredMessage["parts"][number], { type: "tool" }>;
type ToolResult = z.infer<typeof tabularOutput>["value"];

function ToolCall({
	name,
	sql,
	rowCount,
	errorCode,
	rerun,
	result,
	children,
	chartTitle,
}: Omit<ToolSummary, "type"> & {
	rerun?: ReactNode;
	result?: ToolResult;
	children?: ReactNode;
	chartTitle?: string;
}) {
	return (
		<div className="min-w-0 space-y-2 rounded-md border p-3 text-sm">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				{chartTitle ? (
					<span className="font-medium">{chartTitle}</span>
				) : (
					<code>{name}</code>
				)}
				{rowCount !== undefined && (
					<span>
						{rowCount} {rowCount === 1 ? "row" : "rows"}
					</span>
				)}
				{errorCode && <span className="text-destructive">{errorCode}</span>}
				{rerun}
			</div>
			{sql && (
				<pre className="overflow-x-auto rounded bg-muted p-2">
					<code>{sql}</code>
				</pre>
			)}
			{result && <ResultGrid columns={result.columns} rows={result.rows} />}
			{children}
			{result?.truncated && (
				<p>
					Showing only the first {result.rows.length}{" "}
					{result.rows.length === 1 ? "row" : "rows"}.
				</p>
			)}
		</div>
	);
}

function LiveChart({ output }: { output: unknown }) {
	const result = useMemo(
		() => chartOutput.safeParse(output).data?.value,
		[output],
	);
	const problem = result
		? checkColumns(result.spec, result.columns)
		: "Could not display this chart.";
	if (problem || !result)
		return (
			<p role="alert" className="text-destructive">
				{problem}
			</p>
		);
	return (
		<ToolCall
			name="render_chart"
			sql={result.spec.sql}
			rowCount={result.rows.length}
		>
			<Chart spec={result.spec} data={result} />
			{result.truncated && (
				<p>Showing only the first {result.rows.length} rows.</p>
			)}
		</ToolCall>
	);
}

function streamedPart(part: UIMessage["parts"][number], index: number) {
	if (part.type === "text")
		return (
			<p key={index} className="whitespace-pre-wrap break-words">
				{part.text}
			</p>
		);
	if (!isToolUIPart(part) || part.state === "input-streaming") return null;
	const name = getToolName(part);
	if (name === "render_chart" && part.state === "output-available")
		return <LiveChart key={part.toolCallId} output={part.output} />;
	const input = part.input;
	const sql =
		name === "run_query" &&
		input &&
		typeof input === "object" &&
		"sql" in input &&
		typeof input.sql === "string"
			? input.sql
			: undefined;
	const output =
		part.state === "output-available" &&
		(name === "run_query" || name === "sample_rows")
			? tabularOutput.safeParse(part.output).data?.value
			: undefined;
	const errorCode =
		part.state === "output-error"
			? (/^[a-z][a-z-]+(?=:)/.exec(part.errorText)?.[0] ?? "tool-failed")
			: undefined;
	return (
		<ToolCall
			key={part.toolCallId}
			name={name}
			sql={sql}
			rowCount={output?.rows.length}
			errorCode={errorCode}
			result={output}
		>
			{name === "render_chart" && part.state === "output-error" && (
				<p role="alert" className="text-destructive">
					{part.errorText.replace(/^[a-z][a-z-]+:\s*/, "")}
				</p>
			)}
		</ToolCall>
	);
}

export function ChatTranscript({
	history,
	live,
	rerun,
}: {
	history: StoredMessage[];
	live: UIMessage[];
	rerun: (sql: string) => ReactNode;
}) {
	return (
		<ol aria-label="Messages" aria-live="polite" className="min-w-0 space-y-3">
			{history.map(({ id, role, parts, unreadable }) => (
				<li key={id} className="min-w-0 space-y-2">
					<p className="text-sm font-semibold">
						{role === "user" ? "You" : "Assistant"}
					</p>
					{unreadable && (
						<p className="text-sm text-muted-foreground">
							This message could not be read.
						</p>
					)}
					{parts.map((part, index) =>
						part.type === "text" ? (
							// biome-ignore lint/suspicious/noArrayIndexKey: Saved parts have no IDs and their order is immutable.
							<p key={index} className="whitespace-pre-wrap break-words">
								{part.text}
							</p>
						) : (
							<ToolCall
								// biome-ignore lint/suspicious/noArrayIndexKey: Saved parts have no IDs and their order is immutable.
								key={index}
								{...part}
								chartTitle={
									part.name === "render_chart"
										? chartSpecSchema.safeParse(part.chartSpec).data?.title
										: undefined
								}
								rerun={
									(part.name === "run_query" || part.name === "render_chart") &&
									part.sql &&
									part.rowCount !== undefined
										? rerun(part.sql)
										: undefined
								}
							/>
						),
					)}
				</li>
			))}
			{live.map(({ id, role, parts }) => (
				<li key={id} className="min-w-0 space-y-2">
					<p className="text-sm font-semibold">
						{role === "user" ? "You" : "Assistant"}
					</p>
					{parts.map(streamedPart)}
				</li>
			))}
		</ol>
	);
}
