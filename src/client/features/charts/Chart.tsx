import { lazy, Suspense } from "react";
import type { toEChartsOption } from "../../charts/echarts-option.ts";

const ChartView = lazy(() => import("./ChartView.tsx"));

export type ChartProps = {
	spec: Parameters<typeof toEChartsOption>[0];
	data: Parameters<typeof toEChartsOption>[1];
};

export function Chart(props: ChartProps) {
	return (
		<Suspense
			fallback={
				<p
					role="status"
					className="h-72 rounded bg-muted p-3 text-muted-foreground"
				>
					Loading chart…
				</p>
			}
		>
			<ChartView {...props} />
		</Suspense>
	);
}
