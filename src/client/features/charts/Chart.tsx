import { lazy, Suspense } from "react";
import type { toEChartsOption } from "./echarts-option.ts";

const ChartView = lazy(() => import("./ChartView.tsx"));

export type ChartProps = {
	spec: Parameters<typeof toEChartsOption>[0];
	data: Parameters<typeof toEChartsOption>[1];
	/** Label the preview's full-size action and describe its data, including for KPIs. */
	fullSize?: { label: string; description: string };
};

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
							className="h-64 rounded bg-muted p-3 text-foreground"
						>
							Loading chart…
						</p>
						{(props.spec.type !== "kpi" || props.fullSize) && (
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
