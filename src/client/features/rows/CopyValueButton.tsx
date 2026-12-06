import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import type { Value } from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
import { cellCopyText } from "./cell-value.ts";

export function CopyValueButton({
	value,
	json,
}: {
	value: Value;
	json?: boolean;
}) {
	const label = json ? "Copy JSON" : "Copy cell";
	return (
		<Button
			type="button"
			variant="outline"
			size="sm"
			className="min-h-11 shrink-0 md:min-h-7"
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(
						json ? JSON.stringify(value, null, 2) : cellCopyText(value),
					);
					toast.success(json ? "Row JSON copied" : "Cell copied");
				} catch {
					toast.error("Could not copy to the clipboard.");
				}
			}}
		>
			<CopyIcon aria-hidden="true" />
			{label}
		</Button>
	);
}
