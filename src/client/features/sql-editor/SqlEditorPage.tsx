import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ChevronDownIcon,
	DownloadIcon,
	HistoryIcon,
	PlayIcon,
	PlusIcon,
	SparklesIcon,
} from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import type { DriverErrorCode } from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import { Label } from "../../components/ui/label.tsx";
import { Sheet, SheetTrigger } from "../../components/ui/sheet.tsx";
import {
	DriverRequestError,
	driverErrorLabel,
} from "../../lib/driver-request-error.ts";
import { formatDuration, formatNumber } from "../../lib/format.ts";
import { RequestError } from "../../lib/request-error.ts";
import { sqlDraftKey } from "../../lib/workbench-storage.ts";
import { ChartSuggestions } from "../charts/index.ts";
import { connectionQuery } from "../connections/index.ts";
import { demoLimits, useDemoMode } from "../demo/index.ts";
import { AiSettingsRequired, useLlmConfigured } from "../llm/index.ts";
import { ResultGrid } from "../rows/index.ts";
import { useTabTitle, useViewStatus } from "../workbench/index.ts";
import {
	completionsQuery,
	executeSql,
	generateSql,
	type QueryInput,
	queryLimits,
	sqlHistoryQuery,
} from "./api.ts";
import { toCsv } from "./csv.ts";
import { DemoChart } from "./DemoChart.tsx";
import { DemoPresets } from "./DemoPresets.tsx";
import { SqlEditor } from "./SqlEditor.tsx";
import { SqlHistoryPanel } from "./SqlHistoryPanel.tsx";
import { SqlSplit } from "./SqlSplit.tsx";
import "./sql-workspace.css";

const queryErrors: Record<DriverErrorCode, string> = {
	connection: "Could not connect to the database.",
	auth: "The database rejected the connection credentials.",
	timeout: "The query exceeded the timeout.",
	syntax: "The database could not parse the statement.",
	permission: "The connection lacks permission to run this statement.",
	"read-only": "The connection only permits read-only statements.",
	other: "The database could not run the query.",
};

const toolbarButton = "h-11 lg:h-7";

// The demo caps every statement, so the limit fields start at the caps and stop there.
const demoBounds = {
	maxRows: { ...queryLimits.maxRows, max: demoLimits.maxRows },
	timeoutMs: { ...queryLimits.timeoutMs, max: demoLimits.queryTimeoutMs },
};

export function SqlEditorPage({
	userId,
	connectionId,
	tab,
	initialStatement,
	openNewQuery,
}: {
	userId: string;
	connectionId: string;
	tab: string;
	initialStatement?: { sql: string };
	openNewQuery: () => void;
}) {
	const id = useId();
	const queryClient = useQueryClient();
	const form = useRef<HTMLFormElement>(null);
	const editorPane = useRef<HTMLDivElement>(null);
	const returnToEditor = useRef(false);
	const running = useRef(false);
	const draftKey = sqlDraftKey(userId, connectionId, tab);
	const [statement, setStatement] = useState(() => {
		try {
			return sessionStorage.getItem(draftKey) ?? "";
		} catch {
			return "";
		}
	});
	const [loadedStatement, setLoadedStatement] = useState(initialStatement);
	const [request, setRequest] = useState("");
	const [historyOpen, setHistoryOpen] = useState(false);
	const demo = useDemoMode();
	const bounds = demo ? demoBounds : queryLimits;
	const [limits, setLimits] = useState({
		maxRows: String(
			demo ? demoLimits.maxRows : queryLimits.maxRows.defaultValue,
		),
		timeoutMs: String(
			demo ? demoLimits.queryTimeoutMs : queryLimits.timeoutMs.defaultValue,
		),
	});
	const connection = useQuery(connectionQuery(userId, connectionId));
	const completions = useQuery(completionsQuery(userId, connectionId));
	const { configured } = useLlmConfigured();
	const generation = useMutation({
		mutationFn: (request: string) => generateSql(connectionId, request),
		retry: false,
		gcTime: 0,
	});
	const execution = useMutation({
		mutationFn: (input: QueryInput) => executeSql(connectionId, input),
		retry: false,
		gcTime: 0,
		onSettled: () => {
			running.current = false;
			void queryClient.invalidateQueries({
				queryKey: sqlHistoryQuery(userId, connectionId).queryKey,
			});
		},
	});
	const executionError = execution.error;
	const driverCode =
		executionError instanceof DriverRequestError
			? executionError.code
			: undefined;
	const errorLabel =
		executionError &&
		(driverCode
			? queryErrors[driverCode as DriverErrorCode]
			: executionError instanceof RequestError && executionError.status === 413
				? executionError.message
				: demo &&
						executionError instanceof RequestError &&
						executionError.status === 429
					? "The demo is busy. Wait a few seconds, then run the query again."
					: "Could not run query.");
	const position =
		execution.error instanceof DriverRequestError &&
		execution.variables?.sql === statement
			? execution.error.position
			: undefined;
	const problem = useMemo(
		() =>
			errorLabel && position ? { ...position, message: errorLabel } : undefined,
		[errorLabel, position],
	);
	const result = execution.data;
	const count = result?.rows.length;
	const resultCount =
		count === undefined
			? undefined
			: `${formatNumber(count)} ${count === 1 ? "row" : "rows"}`;
	const duration = result ? formatDuration(result.durationMs) : undefined;
	const generationError = generation.error;
	const needsAiSettings =
		configured === false ||
		(generationError instanceof RequestError && generationError.status === 409);
	const generationForbidden =
		generationError instanceof RequestError && generationError.status === 403;
	const generationDisabled =
		generation.isPending || needsAiSettings || generationForbidden;

	useTabTitle(tab === "1" ? undefined : `SQL ${tab.slice(0, 8)}`);
	useViewStatus(resultCount ? `${resultCount} in ${duration}` : undefined);

	function runPreset(sql: string) {
		if (running.current || !form.current?.reportValidity()) return;
		setLoadedStatement({ sql });
		updateDraft(sql);
		running.current = true;
		execution.mutate({
			sql,
			maxRows: Number(limits.maxRows),
			timeoutMs: Number(limits.timeoutMs),
		});
	}

	function updateDraft(sql: string) {
		setStatement(sql);
		try {
			if (sql) sessionStorage.setItem(draftKey, sql);
			else sessionStorage.removeItem(draftKey);
		} catch {
			// Edits still work when storage is disabled.
		}
	}

	return (
		<section className="sql-workspace flex min-h-full min-w-0 flex-col lg:h-full lg:min-h-[36rem]">
			<h1 className="sr-only">SQL editor</h1>
			{connection.isPending && (
				<p className="p-3" role="status">
					Loading connection…
				</p>
			)}
			{connection.isError && (
				<p className="p-3 text-destructive" role="alert">
					Could not load the connection.
				</p>
			)}
			{connection.data && (
				<Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
					<form
						className="relative z-10 flex shrink-0 flex-wrap items-center gap-2 border-b bg-background px-3 py-2"
						ref={form}
						onSubmit={(event) => {
							event.preventDefault();
							if (running.current || !statement.trim()) return;
							running.current = true;
							execution.mutate({
								sql: statement,
								maxRows: Number(limits.maxRows),
								timeoutMs: Number(limits.timeoutMs),
							});
							for (const menu of event.currentTarget.querySelectorAll(
								"details",
							)) {
								if (menu.contains(document.activeElement))
									menu.querySelector("summary")?.focus();
								menu.open = false;
							}
						}}
					>
						<Button
							type="submit"
							className={toolbarButton}
							aria-keyshortcuts="Control+Enter Meta+Enter"
							disabled={execution.isPending || !statement.trim()}
						>
							<PlayIcon aria-hidden="true" />
							Run
							<Kbd
								aria-hidden="true"
								className="hidden bg-primary-foreground/10 text-primary-foreground sm:inline-flex"
							>
								⌘/Ctrl ↵
							</Kbd>
						</Button>
						{(
							[
								["maxRows", "Row limit"],
								["timeoutMs", "Timeout (ms)"],
							] as const
						).map(([field, label]) => (
							<details key={field} className="relative">
								<summary className="flex h-11 cursor-pointer list-none items-center gap-1 rounded-md border border-input bg-card px-2 font-semibold hover:bg-accent lg:h-7 [&::-webkit-details-marker]:hidden">
									{field === "maxRows"
										? `Limit ${formatNumber(Number(limits.maxRows))}`
										: `Timeout ${formatDuration(Number(limits.timeoutMs))}`}
									<ChevronDownIcon aria-hidden="true" className="size-3" />
								</summary>
								<div className="absolute top-full left-0 z-10 mt-1 grid w-36 gap-1 rounded-md border bg-popover p-2 shadow-overlay">
									<Label htmlFor={`${id}-${field}`}>{label}</Label>
									<Input
										id={`${id}-${field}`}
										type="number"
										className="h-11 lg:h-7"
										step={1}
										required
										min={bounds[field].min}
										max={bounds[field].max}
										value={limits[field]}
										onChange={(event) =>
											setLimits((current) => ({
												...current,
												[field]: event.target.value,
											}))
										}
										onInvalid={(event) => {
											const menu = event.currentTarget.closest("details");
											if (menu) menu.open = true;
										}}
										onKeyDown={(event) => {
											if (event.key !== "Escape") return;
											const menu = event.currentTarget.closest("details");
											if (menu) menu.open = false;
											menu?.querySelector("summary")?.focus();
										}}
									/>
								</div>
							</details>
						))}
						<div className="flex flex-wrap gap-2 lg:ml-auto">
							<Button
								type="button"
								className={toolbarButton}
								variant="ghost"
								onClick={openNewQuery}
							>
								<PlusIcon aria-hidden="true" />
								New query
							</Button>
							{!demo && (
								<SheetTrigger asChild>
									<Button
										type="button"
										className={toolbarButton}
										variant="outline"
									>
										<HistoryIcon aria-hidden="true" />
										History
									</Button>
								</SheetTrigger>
							)}
							<Button
								type="button"
								className={toolbarButton}
								variant="outline"
								disabled={!result}
								onClick={() => {
									if (!result) return;
									const blob = new Blob([toCsv(result.columns, result.rows)], {
										type: "text/csv;charset=utf-8",
									});
									const url = URL.createObjectURL(blob);
									const link = document.createElement("a");
									link.href = url;
									link.download = `query-${new Date().toISOString().slice(0, 10)}.csv`;
									try {
										link.click();
									} finally {
										setTimeout(() => URL.revokeObjectURL(url), 0);
									}
								}}
							>
								<DownloadIcon aria-hidden="true" />
								Download CSV
							</Button>
						</div>
					</form>

					{demo ? (
						<DemoPresets disabled={execution.isPending} onPick={runPreset} />
					) : (
						<form
							className="shrink-0 border-b bg-card px-3 py-2"
							onSubmit={(event) => {
								event.preventDefault();
								if (!generationDisabled && request.trim())
									generation.mutate(request.trim());
							}}
						>
							<div className="flex items-center gap-2">
								<SparklesIcon
									aria-hidden="true"
									className="size-4 shrink-0 text-muted-foreground"
								/>
								<Label htmlFor={`${id}-sql-request`} className="sr-only">
									Describe the query
								</Label>
								<Input
									id={`${id}-sql-request`}
									className="h-11 min-w-0 flex-1 lg:h-7"
									placeholder="Describe the query to generate SQL"
									value={request}
									maxLength={2_000}
									disabled={generationDisabled}
									onChange={(event) => setRequest(event.target.value)}
								/>
								<Button
									type="submit"
									className={toolbarButton}
									variant="outline"
									disabled={generationDisabled || !request.trim()}
								>
									Generate
								</Button>
							</div>
							<div
								aria-live="polite"
								className="text-ui-sm text-muted-foreground empty:hidden [&>p]:mt-2 max-lg:[&_a]:inline-flex max-lg:[&_a]:min-h-11 max-lg:[&_a]:items-center"
							>
								{generation.isPending && <p>Generating SQL…</p>}
								{generation.data && <p>{generation.data.explanation}</p>}
								{needsAiSettings ? (
									<AiSettingsRequired />
								) : (
									generationError && (
										<p>
											{generationError instanceof RequestError
												? generationError.message
												: "Could not generate SQL."}
										</p>
									)
								)}
							</div>
						</form>
					)}

					<SqlSplit
						kind="editor"
						first={
							<div className="flex min-h-0 flex-col max-lg:h-48 lg:h-full">
								{completions.isError && (
									<p
										role="status"
										className="px-3 py-1 text-ui-sm text-muted-foreground"
									>
										{driverErrorLabel(
											completions.error,
											"Could not load SQL completions.",
										)}
									</p>
								)}
								<div ref={editorPane} className="min-h-0 flex-1">
									<SqlEditor
										engine={connection.data.engine}
										database={connection.data.database}
										schema={completions.data}
										problem={problem}
										initialSql={statement}
										loadedStatement={loadedStatement}
										proposal={generation.data}
										onChange={updateDraft}
										onRun={() => form.current?.requestSubmit()}
									/>
								</div>
							</div>
						}
						second={
							<SqlSplit
								kind="output"
								first={
									<section
										aria-label="Query result"
										className="flex min-h-48 min-w-0 flex-col max-lg:border-t lg:h-full"
									>
										<header className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b bg-background px-3 py-2">
											<h2 className="font-semibold">Result</h2>
											<p
												role="status"
												className="text-ui-sm text-muted-foreground"
											>
												{execution.isPending && "Running query…"}
												{resultCount && `${resultCount} · ${duration}`}
											</p>
										</header>
										{errorLabel && (
											<p role="alert" className="px-3 py-2 text-destructive">
												{errorLabel}
												{position &&
													` Line ${position.line}${position.column === undefined ? "" : `, column ${position.column}`}.`}
											</p>
										)}
										{result?.truncated && (
											<p className="px-3 py-2 text-ui-sm text-warning">
												Showing only the first {resultCount}.
											</p>
										)}
										{result && (
											<div className="flex min-h-0 flex-1 flex-col p-2 max-lg:h-72 max-lg:flex-none">
												<ResultGrid
													columns={result.columns}
													rows={result.rows}
													fill
												/>
											</div>
										)}
										{!result && !execution.isPending && !errorLabel && (
											<EmptyState
												icon={PlayIcon}
												title="Run a query to see its results."
											/>
										)}
									</section>
								}
								second={
									<section
										aria-label="Chart"
										className="min-w-0 max-lg:border-t lg:h-full lg:overflow-auto"
									>
										<header className="border-b bg-background px-3 py-2">
											<h2 className="font-semibold">Chart</h2>
										</header>
										<div className="p-3 max-lg:[&_[data-slot=button]]:min-h-11">
											{demo ? (
												<DemoChart
													sql={execution.variables?.sql}
													result={result}
												/>
											) : result && execution.variables ? (
												<ChartSuggestions
													key={execution.submittedAt}
													connectionId={connectionId}
													source={{ type: "query", ...execution.variables }}
												/>
											) : (
												<p className="text-ui-sm text-muted-foreground">
													Run a query to suggest charts.
												</p>
											)}
										</div>
									</section>
								}
							/>
						}
					/>
					{!demo && historyOpen && (
						<SqlHistoryPanel
							userId={userId}
							connectionId={connectionId}
							onLoad={(sql) => {
								returnToEditor.current = true;
								setLoadedStatement({ sql });
								setHistoryOpen(false);
							}}
							onCloseAutoFocus={(event) => {
								if (!returnToEditor.current) return;
								returnToEditor.current = false;
								const editor =
									editorPane.current?.querySelector<HTMLElement>(".cm-content");
								if (editor) {
									event.preventDefault();
									editor.focus();
								}
							}}
						/>
					)}
				</Sheet>
			)}
		</section>
	);
}
