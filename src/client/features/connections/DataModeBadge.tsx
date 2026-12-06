import { EyeIcon } from "lucide-react";
import { Badge } from "../../components/ui/badge.tsx";
import type { SavedConnection } from "./form-settings.ts";

type DataMode = SavedConnection["aiDataMode"];

const labels = {
	schema: "schema only",
	samples: "sample rows",
	results: "query results",
} satisfies Record<DataMode, string>;

export function DataModeBadge({ mode }: { mode: DataMode }) {
	return (
		<Badge
			variant="outline"
			className="rounded-xs bg-selection text-ui-sm text-foreground"
		>
			<EyeIcon aria-hidden="true" />
			AI sees: {labels[mode]}
		</Badge>
	);
}
