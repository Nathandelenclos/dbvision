import { Button } from "../../components/ui/button.tsx";
import { demoLimits } from "../demo/index.ts";
import { demoPresets } from "./demo-presets.ts";

/** One-click example queries, shown in the demo in place of AI SQL generation. */
export function DemoPresets({
	disabled,
	onPick,
}: {
	disabled: boolean;
	onPick: (sql: string) => void;
}) {
	return (
		<section
			aria-label="Example queries"
			className="shrink-0 border-b bg-card px-3 py-2"
		>
			<p className="text-ui-sm text-muted-foreground">
				Pick an example, or write your own read-only SQL on the sample shop
				database. Results stop at {demoLimits.maxRows} rows and{" "}
				{demoLimits.queryTimeoutMs / 1000} seconds. The demo does not keep SQL
				history.
			</p>
			<ul className="mt-2 flex gap-2 overflow-x-auto pb-1 lg:flex-wrap">
				{demoPresets.map(({ id, title, sql }) => (
					<li key={id} className="shrink-0">
						<Button
							type="button"
							variant="outline"
							className="h-11 focus-visible:-outline-offset-2 lg:h-7"
							disabled={disabled}
							onClick={() => onPick(sql)}
						>
							{title}
						</Button>
					</li>
				))}
			</ul>
		</section>
	);
}
