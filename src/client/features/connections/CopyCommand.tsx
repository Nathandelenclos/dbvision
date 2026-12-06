import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";

/** A shell command to copy, with the client it is for. */
export function CopyCommand({
	label,
	command,
}: {
	label: string;
	command: string;
}) {
	const [copied, setCopied] = useState(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(command);
			setCopied(true);
			toast.success(`Copied the ${label} command`);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			toast.error("Could not copy. Select the command and copy it by hand.");
		}
	}

	return (
		<div className="grid gap-1">
			<p className="text-ui-sm font-semibold">{label}</p>
			<div className="flex items-start gap-1 rounded-md border bg-muted p-2">
				<code className="min-w-0 flex-1 font-mono text-ui-sm wrap-anywhere select-all">
					{command}
				</code>
				<Button
					type="button"
					variant="ghost"
					size="icon-xs"
					aria-label={`Copy the ${label} command`}
					onClick={copy}
					className="size-11 shrink-0 md:size-6"
				>
					{copied ? (
						<CheckIcon aria-hidden="true" />
					) : (
						<CopyIcon aria-hidden="true" />
					)}
				</Button>
			</div>
		</div>
	);
}
