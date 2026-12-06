import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { demoRestrictionFor, useDemoMode } from "../demo/index.ts";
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
	const demo = useDemoMode();
	const [tabs, setTabs] = useState(() => {
		const saved = readTabs(key, connectionId);
		const available = demo
			? saved.filter(
					({ href }) =>
						!demoRestrictionFor(new URL(href, window.location.origin).pathname),
				)
			: saved;
		return openTab(available, active, title);
	});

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
