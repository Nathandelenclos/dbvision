import { BarChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
	GridComponent,
	LegendComponent,
	TooltipComponent,
} from "echarts/components";
import { init, use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import type { ChartProps } from "./Chart.tsx";
import { toEChartsOption } from "./echarts-option.ts";

use([
	BarChart,
	LineChart,
	PieChart,
	ScatterChart,
	GridComponent,
	LegendComponent,
	TooltipComponent,
	CanvasRenderer,
]);

const lightColors = ["#1d4ed8", "#0f766e", "#c2410c", "#7e22ce", "#be123c"];
const darkColors = ["#93c5fd", "#5eead4", "#fdba74", "#d8b4fe", "#fda4af"];
type ChartOption = Extract<
	ReturnType<typeof toEChartsOption>,
	{ kind: "chart" }
>["option"];

const chartHeight = (large: boolean) =>
	large ? "h-[min(70dvh,48rem)]" : "h-64";

function ChartCanvas({
	option,
	dark,
	title,
	descriptionId,
	className,
}: {
	option: ChartOption;
	dark: boolean;
	title: string;
	descriptionId: string;
	className: string;
}) {
	const element = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!element.current) return;
		const chart = init(element.current, dark ? "dark" : undefined, {
			renderer: "canvas",
		});
		const observer = new ResizeObserver(() => chart.resize());
		observer.observe(element.current);
		chart.setOption(option);
		return () => {
			observer.disconnect();
			chart.dispose();
		};
	}, [dark, option]);
	return (
		<div
			ref={element}
			role="img"
			aria-label={title}
			aria-describedby={descriptionId}
			className={className}
		/>
	);
}

export default function ChartView({
	spec,
	data,
	expandable = true,
	large = false,
}: ChartProps) {
	const descriptionId = useId();
	const dialog = useRef<HTMLDialogElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const [expanded, setExpanded] = useState(false);
	const [dark, setDark] = useState(() =>
		document.documentElement.classList.contains("dark"),
	);
	useEffect(() => {
		const root = document.documentElement;
		const observer = new MutationObserver(() =>
			setDark(root.classList.contains("dark")),
		);
		observer.observe(root, { attributes: true, attributeFilter: ["class"] });
		return () => observer.disconnect();
	}, []);
	const chart = useMemo(() => {
		const chart = toEChartsOption(spec, data, {
			colors: dark ? darkColors : lightColors,
			textColor: dark ? "#fafafa" : "#171717",
		});
		if (chart.kind === "chart") {
			delete chart.option.title;
			chart.option.animation = false;
		}
		return chart;
	}, [spec, data, dark]);

	return (
		<div className="space-y-2">
			{chart.kind === "kpi" ? (
				<p className={`grid ${chartHeight(large)} content-center gap-1 px-3`}>
					<span className="text-3xl font-semibold tabular-nums">
						{chart.value?.toLocaleString() ?? "No value"}
					</span>
					{chart.label && (
						<span className="text-muted-foreground">{chart.label}</span>
					)}
				</p>
			) : (
				<>
					<p id={descriptionId} className="sr-only">
						{spec.type} chart using{" "}
						{data.columns.map(({ name }) => name).join(", ")} from{" "}
						{data.rows.length} {data.rows.length === 1 ? "row" : "rows"}.
					</p>
					<ChartCanvas
						option={chart.option}
						dark={dark}
						title={spec.title}
						descriptionId={descriptionId}
						className={`${chartHeight(large)} w-full`}
					/>
					{expandable && (
						<>
							<Button
								ref={trigger}
								type="button"
								variant="outline"
								size="sm"
								onClick={() => {
									dialog.current?.showModal();
									setExpanded(true);
								}}
							>
								View full-size chart
							</Button>
							<dialog
								ref={dialog}
								aria-label={spec.title}
								className="m-auto w-[calc(100%_-_2rem)] max-w-6xl rounded-lg border bg-background p-4 text-foreground backdrop:bg-black/50"
								onClose={() => {
									setExpanded(false);
									trigger.current?.focus();
								}}
							>
								<div className="mb-2 flex items-center justify-between gap-3">
									<p className="wrap-anywhere font-semibold">{spec.title}</p>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => dialog.current?.close()}
									>
										Close full-size chart
									</Button>
								</div>
								{expanded && (
									<ChartCanvas
										option={chart.option}
										dark={dark}
										title={spec.title}
										descriptionId={descriptionId}
										className="h-[min(70dvh,48rem)] w-full"
									/>
								)}
							</dialog>
						</>
					)}
				</>
			)}
		</div>
	);
}
