import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
	closeTab,
	connectionHref,
	openTab,
	readTabs,
	tabStorageKey,
	type WorkbenchTab,
	writeTabs,
} from "./tabs.ts";

export function useWorkbenchTabs(
	userId: string,
	connectionId: string,
	active?: WorkbenchTab,
	title?: string,
) {
	const navigate = useNavigate();
	const key = tabStorageKey(userId, connectionId);
	const [tabs, setTabs] = useState(() =>
		openTab(readTabs(key, connectionId), active, title),
	);

	useEffect(() => {
		setTabs((previous) => openTab(previous, active, title));
	}, [active, title]);

	useEffect(() => {
		writeTabs(key, tabs);
	}, [key, tabs]);

	function close(id: string) {
		const next = closeTab(tabs, id);
		setTabs(next.tabs);
		if (id === active?.id) {
			void navigate({
				href: next.neighbor?.href ?? connectionHref(connectionId),
			});
		}
		return next.neighbor?.id;
	}

	function discard(id: string) {
		setTabs((previous) => closeTab(previous, id).tabs);
	}

	return { tabs, close, discard };
}
