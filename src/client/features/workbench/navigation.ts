import {
	DatabaseIcon,
	FolderOpenIcon,
	HouseIcon,
	MessageSquareIcon,
	NetworkIcon,
	PlugIcon,
	SparklesIcon,
	TerminalIcon,
	UserRoundIcon,
} from "lucide-react";
import type { DemoFeature } from "../demo/index.ts";
import { connectionHref, type WorkbenchTab } from "./tabs.ts";

const connections = {
	label: "Connections",
	icon: DatabaseIcon,
	href: "/connections",
};
const home = { label: "Home", icon: HouseIcon, href: "/" };

type ViewLink = { label: string; feature?: DemoFeature };

export const workspaceLinks: ReadonlyArray<
	ViewLink & {
		icon: typeof FolderOpenIcon;
		suffix: string;
		kinds: WorkbenchTab["kind"][];
	}
> = [
	{
		label: "Explorer",
		icon: FolderOpenIcon,
		suffix: "",
		kinds: ["table", "edit"],
	},
	{ label: "SQL", icon: TerminalIcon, suffix: "/sql", kinds: ["sql"] },
	{
		label: "Chat",
		icon: MessageSquareIcon,
		suffix: "/chat",
		kinds: ["chat"],
		feature: "chat",
	},
	{
		label: "Diagram",
		icon: NetworkIcon,
		suffix: "/diagram",
		kinds: ["diagram"],
	},
];

export const accountLink = {
	label: "Account and appearance",
	icon: UserRoundIcon,
	href: "/settings/account",
};

export const applicationLinks: ReadonlyArray<
	ViewLink & { icon: typeof PlugIcon; href: string }
> = [
	{
		label: "MCP clients",
		icon: PlugIcon,
		href: "/settings/mcp-clients",
		feature: "mcp",
	},
	{
		label: "AI settings",
		icon: SparklesIcon,
		href: "/settings/ai",
		feature: "ai-settings",
	},
	connections,
	home,
];

/** A demo leaves out the views behind features it turns off. */
export function availableLinks<T extends { feature?: DemoFeature }>(
	links: readonly T[],
	demo: boolean,
) {
	return demo ? links.filter(({ feature }) => !feature) : links;
}

export function workbenchLinks(
	connectionId?: string,
	kind?: WorkbenchTab["kind"],
	demo = false,
) {
	return availableLinks(workspaceLinks, demo).map(
		({ suffix, kinds, ...item }) => ({
			...item,
			href: connectionId
				? `${connectionHref(connectionId)}${suffix}`
				: undefined,
			current: kind !== undefined && kinds.includes(kind),
		}),
	);
}

export function pageTitle(pathname: string) {
	if (pathname === "/connections/new") return "New connection";
	return (
		[...applicationLinks, accountLink].find((item) => item.href === pathname)
			?.label ?? "DBVision"
	);
}
