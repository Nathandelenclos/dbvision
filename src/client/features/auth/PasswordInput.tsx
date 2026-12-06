import { Eye, EyeOff } from "lucide-react";
import { type ComponentProps, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { cn } from "../../lib/utils.ts";

/** Password input with an accessible visibility toggle button. */
export function PasswordInput({
	className,
	...props
}: Omit<ComponentProps<typeof Input>, "type">) {
	const [revealed, setRevealed] = useState(false);

	return (
		<div className="relative">
			<Input
				type={revealed ? "text" : "password"}
				className={cn("pr-8", className)}
				{...props}
			/>
			<Button
				type="button"
				variant="ghost"
				size="icon-sm"
				className="absolute top-0 right-0 size-7 text-muted-foreground hover:bg-transparent hover:text-foreground"
				aria-label={revealed ? "Hide password" : "Show password"}
				aria-pressed={revealed}
				onClick={() => setRevealed((current) => !current)}
			>
				{revealed ? (
					<EyeOff className="size-3.5" aria-hidden="true" />
				) : (
					<Eye className="size-3.5" aria-hidden="true" />
				)}
			</Button>
		</div>
	);
}
