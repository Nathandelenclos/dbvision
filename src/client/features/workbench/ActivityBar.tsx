import { Link } from "@tanstack/react-router";
import { type LucideIcon, PanelLeftIcon, UserRoundIcon } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { SheetTrigger } from "../../components/ui/sheet.tsx";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "../../components/ui/tooltip.tsx";
import { type ThemePreference, useTheme } from "../../lib/theme.ts";
import { cn } from "../../lib/utils.ts";
import { useDemoMode } from "../demo/index.ts";
import {
	accountLink,
	applicationLinks,
	availableLinks,
	workbenchLinks,
} from "./navigation.ts";
import type { WorkbenchTab } from "./tabs.ts";

const activityStyle =
	"relative h-11 w-auto min-w-11 shrink-0 flex-col gap-0.5 rounded-none px-0.5 leading-none [&>span]:text-(length:--text-ui-xs) md:flex-row md:gap-0 md:min-w-0 text-muted-foreground focus-visible:-outline-offset-2 md:size-10 aria-[current=page]:bg-selection aria-[current=page]:text-foreground aria-[current=page]:before:absolute aria-[current=page]:before:inset-x-2 aria-[current=page]:before:top-0 aria-[current=page]:before:h-0.5 aria-[current=page]:before:bg-primary md:aria-[current=page]:before:inset-y-2 md:aria-[current=page]:before:left-0 md:aria-[current=page]:before:h-auto md:aria-[current=page]:before:w-0.5 [&_svg]:size-4.5";

export const themeChoices: ReadonlyArray<{
	value: ThemePreference;
	label: string;
}> = [
	{ value: "system", label: "System theme" },
	{ value: "light", label: "Light theme" },
	{ value: "dark", label: "Dark theme" },
];

function ActivityLink({
	label,
	mobile,
	icon: Icon,
	href,
	current,
	onClick,
}: {
	label: string;
	mobile?: boolean;
	icon: LucideIcon;
	href?: string;
	current?: boolean;
	onClick?: () => void;
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					asChild
					variant="ghost"
					size="icon-sm"
					className={cn(
						activityStyle,
						"aria-disabled:cursor-default aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted-foreground",
					)}
				>
					{href ? (
						<Link
							to={href}
							aria-label={label}
							aria-current={current ? "page" : undefined}
							activeOptions={{ exact: true, includeSearch: false }}
							onClick={onClick}
						>
							<Icon aria-hidden="true" />
							{mobile && <span>{label}</span>}
						</Link>
					) : (
						<button type="button" aria-label={label} aria-disabled="true">
							<Icon aria-hidden="true" />
							{mobile && <span>{label}</span>}
						</button>
					)}
				</Button>
			</TooltipTrigger>
			<TooltipContent side="right">
				{href ? label : `${label}: open a connection first`}
			</TooltipContent>
		</Tooltip>
	);
}

export function ActivityBar({
	connectionId,
	kind,
	email,
	mobile,
	showExplorer,
	signOut,
}: {
	connectionId?: string;
	kind?: WorkbenchTab["kind"];
	email: string;
	mobile: boolean;
	showExplorer: () => void;
	signOut: () => void;
}) {
	const { preference, setPreference } = useTheme();
	const demo = useDemoMode();
	const views = workbenchLinks(connectionId, kind, demo);
	const appLinks = availableLinks(applicationLinks, demo);
	const primaryViews = mobile
		? views.filter(({ label }) => label !== "Explorer")
		: views;
	const primaryLinks = mobile
		? appLinks.filter(({ href }) => href === "/connections")
		: appLinks;
	const accountLinks = [
		accountLink,
		...(mobile ? appLinks.filter(({ href }) => href !== "/connections") : []),
	];
	return (
		<nav
			aria-label="Workbench"
			className="flex shrink-0 items-center justify-between overflow-x-auto border-t bg-background pb-[env(safe-area-inset-bottom)] md:w-11 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-t-0 md:border-r md:py-2"
		>
			{mobile && (
				<SheetTrigger asChild>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label="Open explorer"
						aria-keyshortcuts="Meta+B Control+B"
						className={activityStyle}
					>
						<PanelLeftIcon aria-hidden="true" />
						<span>Explorer</span>
					</Button>
				</SheetTrigger>
			)}
			{primaryViews.map((item) => (
				<ActivityLink
					key={item.label}
					{...item}
					mobile={mobile}
					onClick={item.label === "Explorer" ? showExplorer : undefined}
				/>
			))}
			{!mobile && <span className="flex-1" />}
			{primaryLinks.map((item) => (
				<ActivityLink key={item.label} mobile={mobile} {...item} />
			))}
			<DropdownMenu>
				<Tooltip>
					<TooltipTrigger asChild>
						<DropdownMenuTrigger asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label="Account"
								className={cn(
									activityStyle,
									mobile && "sticky right-0 bg-background",
								)}
							>
								<UserRoundIcon aria-hidden="true" />
								{mobile && <span>Account</span>}
							</Button>
						</DropdownMenuTrigger>
					</TooltipTrigger>
					<TooltipContent side={mobile ? "top" : "right"}>
						Account
					</TooltipContent>
				</Tooltip>
				<DropdownMenuContent side={mobile ? "top" : "right"} align="end">
					<DropdownMenuLabel>{email}</DropdownMenuLabel>
					<DropdownMenuSeparator />
					{accountLinks.map(({ href, label }) => (
						<DropdownMenuItem
							asChild
							key={href}
							className={mobile ? "min-h-11" : undefined}
						>
							<Link to={href}>{label}</Link>
						</DropdownMenuItem>
					))}
					{mobile && <DropdownMenuSeparator />}
					<DropdownMenuRadioGroup
						value={preference}
						onValueChange={(value) => {
							const choice = themeChoices.find((item) => item.value === value);
							if (choice) setPreference(choice.value);
						}}
					>
						{themeChoices.map(({ label, value }) => (
							<DropdownMenuRadioItem key={value} value={value}>
								{label}
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
					<DropdownMenuSeparator />
					<DropdownMenuItem onSelect={signOut}>Sign out</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</nav>
	);
}
