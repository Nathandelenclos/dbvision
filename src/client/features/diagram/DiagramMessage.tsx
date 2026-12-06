import { LoaderCircle, Network, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const icons = { loading: LoaderCircle, error: TriangleAlert, empty: Network };

/** One centred state for the diagram area: loading, failure or nothing to show. */
export function DiagramMessage({
	kind,
	children,
	action,
}: {
	kind: keyof typeof icons;
	children: ReactNode;
	action?: ReactNode;
}) {
	const Icon = icons[kind];
	return (
		<div className="m-auto flex max-w-sm flex-col items-center gap-3 p-6 text-center text-reading wrap-anywhere">
			<Icon
				aria-hidden
				className={
					kind === "loading"
						? "size-6 text-muted-foreground motion-safe:animate-spin"
						: kind === "error"
							? "size-6 text-destructive"
							: "size-6 text-muted-foreground"
				}
			/>
			<p
				role={kind === "error" ? "alert" : "status"}
				className="font-semibold text-foreground"
			>
				{children}
			</p>
			{action}
		</div>
	);
}
