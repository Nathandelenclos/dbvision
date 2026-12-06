import { useId } from "react";
import { Card, CardContent } from "../../components/ui/card.tsx";
import { Label } from "../../components/ui/label.tsx";
import { useTheme } from "../../lib/theme.ts";

export function AccountSettings({ email }: { email: string }) {
	const { preference, setPreference } = useTheme();
	const headingId = useId();
	const themeId = useId();

	return (
		<section aria-labelledby={headingId} className="grid gap-3">
			<h2 id={headingId} className="text-view-title font-semibold">
				Account and appearance
			</h2>
			<Card className="rounded-lg py-4 shadow-none">
				<CardContent className="grid gap-4 px-4">
					<p className="wrap-anywhere text-muted-foreground">
						Signed in as <bdi className="text-foreground">{email}</bdi>
					</p>
					<div className="grid gap-2 border-t pt-4 sm:flex sm:items-center sm:justify-between">
						<Label htmlFor={themeId}>Theme</Label>
						<select
							id={themeId}
							className="h-7 rounded-md border border-input bg-background px-3 max-sm:min-h-11"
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
						</select>
					</div>
				</CardContent>
			</Card>
		</section>
	);
}
