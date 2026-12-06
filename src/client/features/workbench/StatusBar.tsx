import { CommandIcon, MoonIcon, SunIcon } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import { useTheme } from "../../lib/theme.ts";
import { ConnectionStatus } from "../connections/index.ts";

export function StatusBar({
	viewStatus,
	userId,
	connectionId,
	openPalette,
	mobile,
}: {
	viewStatus?: string;
	userId: string;
	connectionId?: string;
	openPalette: () => void;
	mobile: boolean;
}) {
	const { theme, setPreference } = useTheme();
	const isDark = theme === "dark";
	return (
		<section
			aria-label="Workbench status"
			className="flex min-w-0 flex-wrap items-center gap-x-2 border-t bg-background px-2 text-ui-sm text-muted-foreground"
		>
			{connectionId && (
				<ConnectionStatus
					key={JSON.stringify([userId, connectionId])}
					userId={userId}
					connectionId={connectionId}
				/>
			)}
			<div className="mr-auto min-w-0" aria-live="polite">
				{viewStatus}
			</div>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				className="h-11 shrink-0 focus-visible:-outline-offset-2 md:h-7"
				onClick={openPalette}
				aria-keyshortcuts="Meta+K Control+K"
			>
				<CommandIcon aria-hidden="true" />
				Command palette
				{!mobile && <Kbd aria-hidden="true">⌘/Ctrl K</Kbd>}
			</Button>
			<Button
				type="button"
				variant="ghost"
				aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
				onClick={() => setPreference(isDark ? "light" : "dark")}
				className="size-11 focus-visible:-outline-offset-2 md:size-7"
			>
				{isDark ? (
					<SunIcon aria-hidden="true" />
				) : (
					<MoonIcon aria-hidden="true" />
				)}
			</Button>
		</section>
	);
}
