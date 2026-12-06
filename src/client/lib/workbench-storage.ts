const tabsPrefix = "dbvision.tabs";
const sqlDraftPrefix = "dbvision.sql.draft";

function segment(id: string) {
	return encodeURIComponent(id).replaceAll(".", "%2E");
}

/** `localStorage` key of the open workbench tabs of one user on one connection. */
export function tabStorageKey(userId: string, connectionId: string) {
	return `${tabsPrefix}.${segment(userId)}.${segment(connectionId)}`;
}

/** `sessionStorage` key of the SQL draft of one user, connection and SQL tab. */
export function sqlDraftKey(userId: string, connectionId: string, tab: string) {
	return `${sqlDraftPrefix}.${segment(userId)}.${segment(connectionId)}.${segment(tab)}`;
}

function removeKeys(
	matches: (key: string) => boolean,
	area: () => Storage = () => localStorage,
) {
	try {
		const storage = area();
		const keys = Array.from(
			{ length: storage.length },
			(_, index) => storage.key(index) ?? "",
		);
		for (const key of keys) if (matches(key)) storage.removeItem(key);
	} catch {
		// A browser can disable web storage: there is nothing stored to clean.
	}
}

/** Forgets the tabs of a connection that no longer exists. */
export function clearConnectionTabs(userId: string, connectionId: string) {
	const key = tabStorageKey(userId, connectionId);
	removeKeys((candidate) => candidate === key);
}

/** Forgets every tab list and SQL draft of a user, for example when they sign out. */
export function clearUserTabs(userId: string) {
	const prefix = `${tabsPrefix}.${segment(userId)}.`;
	removeKeys((key) => key.startsWith(prefix));
	const drafts = `${sqlDraftPrefix}.${segment(userId)}.`;
	removeKeys(
		(key) => key.startsWith(drafts),
		() => sessionStorage,
	);
}
