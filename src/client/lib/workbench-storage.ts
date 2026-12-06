const tabsPrefix = "dbvision.tabs";

function segment(id: string) {
	return encodeURIComponent(id).replaceAll(".", "%2E");
}

/** `localStorage` key of the open workbench tabs of one user on one connection. */
export function tabStorageKey(userId: string, connectionId: string) {
	return `${tabsPrefix}.${segment(userId)}.${segment(connectionId)}`;
}

function removeKeys(matches: (key: string) => boolean) {
	try {
		const keys = Array.from(
			{ length: localStorage.length },
			(_, index) => localStorage.key(index) ?? "",
		);
		for (const key of keys) if (matches(key)) localStorage.removeItem(key);
	} catch {
		// A browser can disable local storage: there is nothing stored to clean.
	}
}

/** Forgets the tabs of a connection that no longer exists. */
export function clearConnectionTabs(userId: string, connectionId: string) {
	const key = tabStorageKey(userId, connectionId);
	removeKeys((candidate) => candidate === key);
}

/** Forgets every tab list of a user, for example when they sign out. */
export function clearUserTabs(userId: string) {
	const prefix = `${tabsPrefix}.${segment(userId)}.`;
	removeKeys((key) => key.startsWith(prefix));
}
