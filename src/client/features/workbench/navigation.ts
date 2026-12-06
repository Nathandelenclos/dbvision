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
import { connectionHref, type WorkbenchTab } from "./tabs.ts";

const connections = {
	label: "Connections",
	icon: DatabaseIcon,
	href: "/connections",
};
const home = { label: "Home", icon: HouseIcon, href: "/" };

export const workspaceLinks = [
	{
		label: "Explorer",
		icon: FolderOpenIcon,
		suffix: "",
		kinds: ["table", "edit"],
	},
	{ label: "SQL", icon: TerminalIcon, suffix: "/sql", kinds: ["sql"] },
	{ label: "Chat", icon: MessageSquareIcon, suffix: "/chat", kinds: ["chat"] },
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

export const applicationLinks = [
	{ label: "MCP clients", icon: PlugIcon, href: "/settings/mcp-clients" },
	{ label: "AI settings", icon: SparklesIcon, href: "/settings/ai" },
	connections,
	home,
];

export function workbenchLinks(
	connectionId?: string,
	kind?: WorkbenchTab["kind"],
) {
	return workspaceLinks.map(({ suffix, kinds, ...item }) => ({
		...item,
		href: connectionId ? `${connectionHref(connectionId)}${suffix}` : undefined,
		current: kind !== undefined && kinds.includes(kind),
	}));
}

export function pageTitle(pathname: string) {
	if (pathname === "/connections/new") return "New connection";
	return (
		[...applicationLinks, accountLink].find((item) => item.href === pathname)
			?.label ?? "DBVision"
	);
}
