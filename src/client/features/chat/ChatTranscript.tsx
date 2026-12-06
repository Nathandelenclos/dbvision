import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { CheckIcon, ChevronRightIcon, CircleAlertIcon } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { z } from "zod";
import {
	chartSpecSchema,
	checkColumns,
	MAX_CHART_ROWS,
} from "../../../shared/charts/spec.ts";
import { cn } from "../../lib/utils.ts";
import { Chart } from "../charts/index.ts";
import { ResultGrid } from "../rows/index.ts";
import type { Conversation } from "./api.ts";
import { CodeBlock } from "./CodeBlock.tsx";
import { Markdown } from "./Markdown.tsx";
import { errorWords, rowsLabel, type Step, stepLabel } from "./steps.ts";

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

export type StoredMessage = Conversation["messages"][number];
type ToolResult = z.infer<typeof tabularOutput>["value"];

const focus =
	"focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

function StepRow({
	step,
	rerun,
	result,
	children,
}: {
	step: Step;
	rerun?: ReactNode;
	result?: ToolResult;
	children?: ReactNode;
}) {
	const detailsId = useId();
	const [open, setOpen] = useState(false);
	const { name, sql, rowCount, errorCode, chartTitle } = step;
	const expandable = !!sql || !!result;
	const Icon = errorCode ? CircleAlertIcon : CheckIcon;
	const summary = (
		<>
			<Icon
				aria-hidden="true"
				className={cn(
					"size-3.5 shrink-0",
					errorCode ? "text-destructive" : "text-success",
				)}
			/>
			<span className="font-semibold">{chartTitle ?? stepLabel(name)}</span>
			{rowCount !== undefined && (
				<span className="text-muted-foreground">{rowsLabel(rowCount)}</span>
			)}
			{errorCode && (
				<>
					<span className="text-destructive">{errorWords(errorCode)}</span>
					<code className="text-muted-foreground">{errorCode}</code>
				</>
			)}
		</>
	);
	return (
		<div className="min-w-0 rounded-md border bg-muted/50 text-ui-sm">
			<div className="flex items-center gap-2 pr-2">
				{expandable ? (
					<button
						type="button"
						aria-expanded={open}
						aria-controls={detailsId}
						onClick={() => setOpen(!open)}
						className={cn(
							"flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-2 py-1 text-left md:min-h-7",
							focus,
						)}
					>
						<ChevronRightIcon
							aria-hidden="true"
							className={cn(
								"size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
								open && "rotate-90",
							)}
						/>
						{summary}
					</button>
				) : (
					<div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 px-2 py-1">
						{summary}
					</div>
				)}
				{rerun}
			</div>
			{open && (
				<div id={detailsId} className="min-w-0 space-y-2 border-t p-2">
					{sql && <CodeBlock>{sql}</CodeBlock>}
					{result && (
						<div className="flex h-72 min-h-0 flex-col">
							<ResultGrid fill columns={result.columns} rows={result.rows} />
						</div>
					)}
					{result?.truncated && (
						<p className="text-muted-foreground">
							Showing only the first {rowsLabel(result.rows.length)}.
						</p>
					)}
				</div>
			)}
			{children}
		</div>
	);
}

function ChartBlock({
	step,
	result,
	rerun,
}: {
	step: Step;
	result: z.infer<typeof chartOutput>["value"];
	rerun?: ReactNode;
}) {
	return (
		<div className="min-w-0 space-y-2">
			<StepRow step={step} rerun={rerun} />
			<div className="min-w-0 rounded-md border bg-card p-3">
				<Chart spec={result.spec} data={result} />
				{result.truncated && (
					<p className="mt-2 text-ui-sm text-muted-foreground">
						Showing only the first {result.rows.length} rows.
					</p>
				)}
			</div>
		</div>
	);
}

function LiveChart({
	output,
	rerun,
}: {
	output: unknown;
	rerun: (sql: string) => ReactNode;
}) {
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
		<ChartBlock
			step={{
				name: "render_chart",
				sql: result.spec.sql,
				rowCount: result.rows.length,
			}}
			result={result}
			rerun={rerun(result.spec.sql)}
		/>
	);
}

type LivePart = UIMessage["parts"][number];

function liveStep(part: LivePart): {
	step: Step;
	result?: ToolResult;
	problem?: string;
} | null {
	if (!isToolUIPart(part) || part.state === "input-streaming") return null;
	const name = getToolName(part);
	const input = part.input;
	const sql =
		name === "run_query" &&
		input &&
		typeof input === "object" &&
		"sql" in input &&
		typeof input.sql === "string"
			? input.sql
			: undefined;
	const result =
		part.state === "output-available" &&
		(name === "run_query" || name === "sample_rows")
			? tabularOutput.safeParse(part.output).data?.value
			: undefined;
	const errorCode =
		part.state === "output-error"
			? (/^[a-z][a-z-]+(?=:)/.exec(part.errorText)?.[0] ?? "tool-failed")
			: undefined;
	return {
		step: { name, sql, rowCount: result?.rows.length, errorCode },
		result,
		problem:
			name === "render_chart" && part.state === "output-error"
				? part.errorText.replace(/^[a-z][a-z-]+:\s*/, "")
				: undefined,
	};
}

function streamedPart(
	part: LivePart,
	index: number,
	role: Role,
	rerun: (sql: string) => ReactNode,
) {
	if (part.type === "text")
		return role === "assistant" ? (
			<Markdown key={index} text={part.text} />
		) : (
			<p key={index} className="whitespace-pre-wrap break-words">
				{part.text}
			</p>
		);
	if (isToolUIPart(part) && getToolName(part) === "render_chart") {
		if (part.state === "output-available")
			return (
				<LiveChart key={part.toolCallId} output={part.output} rerun={rerun} />
			);
	}
	const live = liveStep(part);
	if (!live || !isToolUIPart(part)) return null;
	return (
		<div key={part.toolCallId} className="min-w-0 space-y-1">
			<StepRow
				step={live.step}
				result={live.result}
				rerun={live.result && live.step.sql ? rerun(live.step.sql) : undefined}
			/>
			{live.problem && (
				<p role="alert" className="text-destructive">
					{live.problem}
				</p>
			)}
		</div>
	);
}

/** The steps of the latest assistant answer, saved or streaming. */
export function latestSteps(history: StoredMessage[], live: UIMessage[]) {
	const liveAnswer = live.findLast(({ role }) => role === "assistant");
	if (liveAnswer)
		return liveAnswer.parts.flatMap((part) => liveStep(part)?.step ?? []);
	const saved = history.findLast(({ role }) => role === "assistant");
	return (saved?.parts ?? []).flatMap((part) =>
		part.type === "tool"
			? [
					{
						name: part.name,
						sql: part.sql,
						rowCount: part.rowCount,
						errorCode: part.errorCode,
					},
				]
			: [],
	);
}

type Role = UIMessage["role"];

function Author({ role }: { role: Role }) {
	return (
		<p className="text-ui-xs font-semibold text-muted-foreground">
			{role === "user" ? "You" : "Assistant"}
		</p>
	);
}

function itemClass(role: Role) {
	return cn(
		"min-w-0 space-y-2",
		role === "user" &&
			"ml-auto w-fit max-w-[85%] rounded-lg border bg-muted px-3 py-2",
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
		<ol aria-label="Messages" aria-live="polite" className="min-w-0 space-y-4">
			{history.map(({ id, role, parts, unreadable }) => (
				<li key={id} className={itemClass(role)}>
					<Author role={role} />
					{unreadable && (
						<p className="text-muted-foreground">
							This message could not be read.
						</p>
					)}
					{parts.map((part, index) =>
						part.type === "text" ? (
							role === "assistant" ? (
								// biome-ignore lint/suspicious/noArrayIndexKey: Saved parts have no IDs and their order is immutable.
								<Markdown key={index} text={part.text} />
							) : (
								// biome-ignore lint/suspicious/noArrayIndexKey: Saved parts have no IDs and their order is immutable.
								<p key={index} className="whitespace-pre-wrap break-words">
									{part.text}
								</p>
							)
						) : (
							<StepRow
								// biome-ignore lint/suspicious/noArrayIndexKey: Saved parts have no IDs and their order is immutable.
								key={index}
								step={{
									...part,
									chartTitle:
										part.name === "render_chart"
											? chartSpecSchema.safeParse(part.chartSpec).data?.title
											: undefined,
								}}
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
				<li key={id} className={itemClass(role)}>
					<Author role={role} />
					{parts.map((part, index) => streamedPart(part, index, role, rerun))}
				</li>
			))}
		</ol>
	);
}
