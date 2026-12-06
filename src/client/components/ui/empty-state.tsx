import type { LucideIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

function EmptyState({
	icon: Icon,
	title,
	description,
	action,
	className,
	...props
}: Omit<React.ComponentProps<"div">, "title"> & {
	icon: LucideIcon;
	title: React.ReactNode;
	description?: React.ReactNode;
	action?: React.ReactNode;
}) {
	return (
		<div
			data-slot="empty-state"
			className={cn(
				"grid justify-items-center gap-1 px-4 py-8 text-center",
				className,
			)}
			{...props}
		>
			<Icon
				aria-hidden="true"
				className="mb-1 size-6 text-muted-foreground"
				strokeWidth={1.5}
			/>
			<p className="text-reading font-semibold">{title}</p>
			{description && (
				<p className="max-w-prose text-muted-foreground">{description}</p>
			)}
			{action && <div className="mt-2">{action}</div>}
		</div>
	);
}

export { EmptyState };
