import { DatabaseIcon, FileIcon } from "lucide-react";
import type { SavedConnection } from "./form-settings.ts";

/** A decorative mark: the engine name always sits next to it. */
export function EngineIcon({ engine }: { engine: SavedConnection["engine"] }) {
	const Icon = engine === "sqlite" ? FileIcon : DatabaseIcon;
	return (
		<span
			aria-hidden="true"
			className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground"
		>
			<Icon className="size-4" />
		</span>
	);
}
