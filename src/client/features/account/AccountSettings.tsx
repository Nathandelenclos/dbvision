import { type ReactNode, useId } from "react";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { Label } from "../../components/ui/label.tsx";
import { NativeSelect } from "../../components/ui/native-select.tsx";
import { useTheme } from "../../lib/theme.ts";

export function AccountSettings({
	email,
	demo = false,
	backLink,
}: {
	email: string;
	/** The public demo shares one account, so its changes are turned off. */
	demo?: boolean;
	backLink?: ReactNode;
}) {
	const { preference, setPreference } = useTheme();
	const headingId = useId();
	const themeId = useId();

	return (
		<main
			aria-labelledby={headingId}
			className="mx-auto grid max-w-3xl gap-6 p-4 sm:p-6"
		>
			<header className="flex flex-wrap items-center justify-between gap-3">
				<h1 id={headingId} className="text-page-title font-semibold">
					Account and appearance
				</h1>
				{backLink}
			</header>
			<Card className="rounded-lg py-4 shadow-none">
				<CardContent className="grid gap-4 px-4">
					<p className="wrap-anywhere text-muted-foreground">
						Signed in as <bdi className="text-foreground">{email}</bdi>
					</p>
					{demo && (
						<p className="text-ui-sm text-muted-foreground">
							Everyone shares this demo account, so changing its email, password
							or profile is turned off. The theme stays yours.
						</p>
					)}
					<div className="grid gap-2 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-center">
						<Label htmlFor={themeId}>Theme</Label>
						<NativeSelect
							id={themeId}
							className="sm:min-w-36"
							value={preference}
							onChange={(event) => {
								const { value } = event.currentTarget;
								if (
									value === "system" ||
									value === "light" ||
									value === "dark"
								) {
									setPreference(value);
								}
							}}
						>
							<option value="system">System</option>
							<option value="light">Light</option>
							<option value="dark">Dark</option>
						</NativeSelect>
					</div>
				</CardContent>
			</Card>
		</main>
	);
}
