import { Button } from "../../components/ui/button.tsx";
import {
	DriverRequestError,
	driverErrorLabel,
} from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";
import { AiSettingsRequired } from "../llm/index.ts";
import { type ChartSource, useSuggestCharts } from "./api.ts";
import { Chart } from "./Chart.tsx";
import { ChartErrorBoundary } from "./ChartErrorBoundary.tsx";

const rowCount = new Intl.NumberFormat("en");

/** A "Suggest charts" button and the previews it produces for one data source. */
export function ChartSuggestions({
	connectionId,
	source,
}: {
	connectionId: string;
	source: ChartSource;
}) {
	const suggestion = useSuggestCharts(connectionId, source);
	const { error, data } = suggestion;
	const needsAiSettings = error instanceof RequestError && error.status === 409;
	const disabled = suggestion.isPending || needsAiSettings;
	const rows = data?.result.rows.length ?? 0;
	const resultSize = `${rowCount.format(rows)} ${rows === 1 ? "row" : "rows"}`;

	return (
		<section aria-label="Chart suggestions" className="grid min-w-0 gap-3">
			<div>
				<Button
					type="button"
					variant="outline"
					aria-disabled={disabled}
					className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
					onClick={() => {
						if (!disabled) suggestion.mutate();
					}}
				>
					Suggest charts
				</Button>
			</div>
			<div role="status" className="grid gap-3">
				{needsAiSettings && <AiSettingsRequired />}
				{suggestion.isPending && (
					<p className="grid h-64 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">
						Suggesting charts…
					</p>
				)}
				{data && !suggestion.isPending && (
					<>
						{data.suggestions.length === 0 ? (
							<div className="grid gap-1 rounded-lg border border-dashed p-4">
								<h3 className="font-semibold">No chart to suggest</h3>
								<p className="text-sm text-muted-foreground">
									{data.explanation ?? "No chart fits this data."}
								</p>
							</div>
						) : (
							<>
								<h3 className="text-lg font-semibold">Suggested charts</h3>
								{data.explanation && (
									<p className="text-sm text-muted-foreground">
										{data.explanation}
									</p>
								)}
							</>
						)}
						{data.refreshed && (
							<p className="text-sm text-muted-foreground">
								The query was run again to build these charts.
							</p>
						)}
						{data.result.truncated && data.suggestions.length > 0 && (
							<p className="text-sm text-muted-foreground">
								Charts use only the first {resultSize}.
							</p>
						)}
					</>
				)}
			</div>
			{error && !needsAiSettings && (
				<p role="alert" className="text-destructive">
					{error instanceof DriverRequestError
						? driverErrorLabel(error, "Could not suggest charts.")
						: error instanceof RequestError
							? error.message
							: "Could not suggest charts."}
				</p>
			)}
			{data && !suggestion.isPending && data.suggestions.length > 0 && (
				<ul className="grid gap-4 md:grid-cols-2">
					{data.suggestions.map((spec, index) => (
						// Specs have no identity; a response is replaced as a whole.
						// biome-ignore lint/suspicious/noArrayIndexKey: see above
						<li key={index} className="min-w-0 rounded-lg border p-3">
							<ChartErrorBoundary>
								<Chart
									spec={spec}
									data={data.result}
									fullSize={{
										label: `View full-size chart of ${spec.title}`,
										description: data.refreshed
											? `${resultSize} · query run again`
											: resultSize,
									}}
								/>
							</ChartErrorBoundary>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
