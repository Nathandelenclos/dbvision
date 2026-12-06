import { InfoIcon } from "lucide-react";
import { cn } from "../../lib/utils.ts";

/**
 * Tells every visitor, before sign-in and after, that this is a shared public demo.
 * It sits in the page flow, never over content, and wraps on a phone.
 */
export function DemoBanner({ className }: { className?: string }) {
	return (
		<section
			aria-label="Public demo"
			className={cn(
				"flex shrink-0 items-start gap-2 border-b bg-selection px-3 py-2 text-ui-sm text-foreground",
				className,
			)}
		>
			<InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<p className="min-w-0">
				<strong className="font-semibold">Public demo.</strong> This instance is
				shared with everyone. Its data resets every hour and signs everyone out.
				AI, MCP and connection management are turned off.
			</p>
		</section>
	);
}
