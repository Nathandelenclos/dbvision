import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Label } from "../../components/ui/label.tsx";
import {
	DriverRequestError,
	driverErrorLabel,
} from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";
import { connectionQuery } from "../connections/index.ts";
import { ResultGrid } from "../rows/index.ts";
import {
	completionsQuery,
	executeSql,
	type QueryInput,
	queryLimits,
	sqlHistoryQuery,
} from "./api.ts";
import { toCsv } from "./csv.ts";
import { SqlEditor } from "./SqlEditor.tsx";
import { SqlHistoryPanel } from "./SqlHistoryPanel.tsx";

export function SqlEditorPage({
	userId,
	connectionId,
}: {
	userId: string;
	connectionId: string;
}) {
	const id = useId();
	const queryClient = useQueryClient();
	const form = useRef<HTMLFormElement>(null);
	const running = useRef(false);
	const [statement, setStatement] = useState("");
	const connection = useQuery(connectionQuery(userId, connectionId));
	const completions = useQuery(completionsQuery(userId, connectionId));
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
	const errorLabel =
		execution.error &&
		(execution.error instanceof RequestError && execution.error.status === 413
			? execution.error.message
			: driverErrorLabel(execution.error, "Could not run query."));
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

	return (
		<section className="grid min-w-0 gap-4">
			<h2 className="text-xl font-semibold">SQL editor</h2>
			{connection.isPending && <p role="status">Loading connection…</p>}
			{connection.isError && <p role="alert">Could not load the connection.</p>}
			{connection.data && (
				<form
					className="grid gap-3"
					ref={form}
					onSubmit={(event) => {
						event.preventDefault();
						if (running.current || !statement.trim()) return;
						const fields = new FormData(event.currentTarget);
						running.current = true;
						execution.mutate({
							sql: statement,
							maxRows: Number(fields.get("maxRows")),
							timeoutMs: Number(fields.get("timeoutMs")),
						});
					}}
				>
					<SqlEditor
						engine={connection.data.engine}
						database={connection.data.database}
						schema={completions.data}
						problem={problem}
						statement={statement}
						onChange={setStatement}
						onRun={() => form.current?.requestSubmit()}
					/>
					{completions.isError && (
						<p role="status">
							{driverErrorLabel(
								completions.error,
								"Could not load SQL completions.",
							)}
						</p>
					)}
					<p className="text-sm text-muted-foreground">
						SQL can contain sensitive text. The first 8 KiB are stored encrypted
						in your query history for the configured retention period.
					</p>
					<div className="flex flex-wrap items-end gap-3">
						{(
							[
								["maxRows", "Row limit"],
								["timeoutMs", "Timeout (ms)"],
							] as const
						).map(([field, label]) => (
							<div className="grid gap-1" key={field}>
								<Label htmlFor={`${id}-${field}`}>{label}</Label>
								<Input
									id={`${id}-${field}`}
									name={field}
									type="number"
									className="w-32"
									step={1}
									required
									{...queryLimits[field]}
								/>
							</div>
						))}
						<Button
							type="submit"
							disabled={execution.isPending || !statement.trim()}
						>
							Run
						</Button>
						<Button
							type="button"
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
							Download CSV
						</Button>
					</div>
				</form>
			)}
			{errorLabel && (
				<p role="alert" className="text-destructive">
					{errorLabel}
				</p>
			)}
			<div role="status" className="text-sm text-muted-foreground">
				{execution.isPending && <p>Running query…</p>}
				{result && (
					<>
						<p>
							{result.rows.length} {result.rows.length === 1 ? "row" : "rows"} ·{" "}
							{result.durationMs} ms
						</p>
						{result.truncated && (
							<p>
								Showing only the first {result.rows.length}{" "}
								{result.rows.length === 1 ? "row" : "rows"}.
							</p>
						)}
					</>
				)}
			</div>
			{result && <ResultGrid columns={result.columns} rows={result.rows} />}
			{connection.data && (
				<SqlHistoryPanel
					userId={userId}
					connectionId={connectionId}
					onLoad={setStatement}
				/>
			)}
		</section>
	);
}
