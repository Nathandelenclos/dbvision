import { useMutation } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { Button } from "../../components/ui/button.tsx";
import {
	DriverRequestError,
	driverErrorLabel,
} from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";
import { AiSettingsRequired } from "../llm/index.ts";
import { type ChartSource, suggestCharts } from "./api.ts";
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
	const suggestion = useMutation({
		mutationFn: () => suggestCharts(connectionId, source),
		retry: false,
		gcTime: 0,
	});
	const { error, data } = suggestion;
	const needsAiSettings = error instanceof RequestError && error.status === 409;

	return (
		<section aria-label="Chart suggestions" className="grid min-w-0 gap-3">
			<div>
				<Button
					type="button"
					variant="outline"
					disabled={suggestion.isPending || needsAiSettings}
					onClick={() => suggestion.mutate()}
				>
					Suggest charts
				</Button>
			</div>
			<div role="status" className="grid gap-3">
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
								Charts use only the first{" "}
								{rowCount.format(data.result.rows.length)}{" "}
								{data.result.rows.length === 1 ? "row" : "rows"}.
							</p>
						)}
					</>
				)}
			</div>
			{needsAiSettings && <AiSettingsRequired />}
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
				<ChartErrorBoundary>
					<ul className="grid gap-4 md:grid-cols-2">
						{data.suggestions.map((spec, index) => (
							// Specs have no identity; a response is replaced as a whole.
							// biome-ignore lint/suspicious/noArrayIndexKey: see above
							<li key={index} className="min-w-0 rounded-lg border p-3">
								<Chart spec={spec} data={data.result} expandable={false} />
								<Dialog.Root>
									<Dialog.Trigger asChild>
										<Button
											type="button"
											variant="outline"
											size="sm"
											className="mt-2"
										>
											View full size{" "}
											<span className="sr-only">of {spec.title}</span>
										</Button>
									</Dialog.Trigger>
									<Dialog.Portal>
										<Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
										<Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-6xl -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border bg-background p-4 text-foreground">
											<div className="mb-2 flex items-start justify-between gap-3">
												<Dialog.Title className="sr-only">
													{spec.title}
												</Dialog.Title>
												<Dialog.Description className="text-sm text-muted-foreground">
													{rowCount.format(data.result.rows.length)}{" "}
													{data.result.rows.length === 1 ? "row" : "rows"}
													{data.refreshed && " · query run again"}
												</Dialog.Description>
												<Dialog.Close asChild>
													<Button type="button" variant="outline" size="sm">
														Close
													</Button>
												</Dialog.Close>
											</div>
											<Chart
												spec={spec}
												data={data.result}
												expandable={false}
												large
											/>
										</Dialog.Content>
									</Dialog.Portal>
								</Dialog.Root>
							</li>
						))}
					</ul>
				</ChartErrorBoundary>
			)}
		</section>
	);
}
