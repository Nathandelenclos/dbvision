import { z } from "zod";
import { tabStorageKey } from "../../lib/workbench-storage.ts";

const maxTabs = 20;
const tabSchema = z.object({
	id: z.string().min(1),
	kind: z.enum(["table", "sql", "chat", "diagram", "edit"]),
	title: z.string().min(1),
	href: z.string().startsWith("/"),
});
export type WorkbenchTab = z.infer<typeof tabSchema>;

export function connectionHref(connectionId: string) {
	return `/connections/${encodeURIComponent(connectionId)}`;
}

export function tableHref(connectionId: string, schema: string, table: string) {
	return `${connectionHref(connectionId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}`;
}

/** Id of the tab that shows one saved conversation, or the new one. */
export function chatTabId(conversationId?: string) {
	return `chat:${conversationId || "new"}`;
}

export function tabForUrl(
	connectionId: string,
	href: string,
): WorkbenchTab | undefined {
	if (!href.startsWith("/") || href.startsWith("//")) return;
	try {
		const url = new URL(href, "https://dbvision.invalid");
		if (url.origin !== "https://dbvision.invalid") return;
		const route = url.pathname.match(
			/^\/connections\/([^/]+)(?:\/(sql|chat|diagram|edit)|\/tables\/([^/]+)\/([^/]+)(?:\/data)?)\/?$/,
		);
		if (!route?.[1] || decodeURIComponent(route[1]) !== connectionId) return;
		const [, , view, schema, table] = route;
		if (schema && table) {
			const decodedSchema = decodeURIComponent(schema);
			const decodedTable = decodeURIComponent(table);
			const encodeName = (name: string) =>
				encodeURIComponent(name).replaceAll(".", "%2E");
			return {
				id: `table:${encodeName(decodedSchema)}.${encodeName(decodedTable)}`,
				kind: "table",
				title: `${decodedSchema}.${decodedTable}`,
				href,
			};
		}
		switch (view) {
			case "sql": {
				const number = url.searchParams.get("tab") || "1";
				return {
					id: `sql:${number}`,
					kind: "sql",
					title: number === "1" ? "SQL" : `SQL ${number}`,
					href,
				};
			}
			case "chat":
				return {
					id: chatTabId(url.searchParams.get("conversation") ?? undefined),
					kind: "chat",
					title: "Chat",
					href,
				};
			case "diagram":
				return { id: "diagram", kind: "diagram", title: "Diagram", href };
			case "edit":
				return { id: "edit", kind: "edit", title: "Edit connection", href };
		}
	} catch {
		// Old or malformed URLs can remain in storage.
	}
}

export { tabStorageKey };

export function readTabs(key: string, connectionId: string): WorkbenchTab[] {
	try {
		const saved = z
			.array(z.unknown())
			.parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
		const tabs = new Map<string, WorkbenchTab>();
		for (const entry of saved.slice(0, maxTabs)) {
			const parsed = tabSchema.safeParse(entry);
			if (!parsed.success) continue;
			const tab = parsed.data;
			const route = tabForUrl(connectionId, tab.href);
			if (route?.id === tab.id && route.kind === tab.kind)
				tabs.set(tab.id, tab);
		}
		return [...tabs.values()];
	} catch {
		return [];
	}
}

export function writeTabs(key: string, tabs: WorkbenchTab[]) {
	try {
		localStorage.setItem(key, JSON.stringify(tabs));
	} catch {
		// Tabs still work for the current session when persistence is unavailable.
	}
}

export function openTab(
	tabs: WorkbenchTab[],
	tab?: WorkbenchTab,
	title?: string,
) {
	if (!tab) return tabs;
	const existing = tabs.find((entry) => entry.id === tab.id);
	const next = { ...tab, title: title ?? existing?.title ?? tab.title };
	if (!existing) return [...tabs, next].slice(-maxTabs);
	if (existing.title === next.title && existing.href === next.href) return tabs;
	return tabs.map((entry) => (entry.id === next.id ? next : entry));
}

export function closeTab(tabs: WorkbenchTab[], id: string) {
	const index = tabs.findIndex((tab) => tab.id === id);
	return {
		tabs: tabs.filter((tab) => tab.id !== id),
		neighbor: tabs[index + 1] ?? tabs[index - 1],
	};
}
