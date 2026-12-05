import { lazy, Suspense } from "react";
import type { toEChartsOption } from "./echarts-option.ts";

const ChartView = lazy(() => import("./ChartView.tsx"));

export type ChartProps = {
	spec: Parameters<typeof toEChartsOption>[0];
	data: Parameters<typeof toEChartsOption>[1];
	/** Offer the built-in full-size dialog. Callers that open their own large view turn it off. */
	expandable?: boolean;
	/** Fill a large view instead of an inline card. */
	large?: boolean;
};

const chartHeight = (large?: boolean) =>
	large ? "h-[min(70dvh,48rem)]" : "h-64";

export function Chart(props: ChartProps) {
	return (
		<figure className="min-w-0 space-y-2">
			<figcaption className="wrap-anywhere font-semibold">
				{props.spec.title}
			</figcaption>
			<Suspense
				fallback={
					<div className="space-y-2">
						<p
							role="status"
							className={`${chartHeight(props.large)} rounded bg-muted p-3 text-muted-foreground`}
						>
							Loading chart…
						</p>
						{props.spec.type !== "kpi" && props.expandable !== false && (
							<div className="h-8" />
						)}
					</div>
				}
			>
				<ChartView {...props} />
			</Suspense>
		</figure>
	);
}
