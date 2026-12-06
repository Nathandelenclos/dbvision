import { ChevronDownIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "../../lib/utils.ts";

/** A browser `select` drawn with the control tokens. Use it for short, fixed lists. */
function NativeSelect({
	className,
	children,
	...props
}: React.ComponentProps<"select">) {
	return (
		<div data-slot="native-select-wrapper" className="relative w-full">
			<select
				data-slot="native-select"
				className={cn(
					"h-7 w-full appearance-none rounded-md border border-input bg-card py-1 pr-8 pl-3 text-(length:--text-ui) text-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive max-md:min-h-11",
					className,
				)}
				{...props}
			>
				{children}
			</select>
			<ChevronDownIcon
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground"
			/>
		</div>
	);
}

export { NativeSelect };
