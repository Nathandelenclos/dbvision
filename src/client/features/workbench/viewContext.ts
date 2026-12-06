import { createContext, useContext, useEffect } from "react";

type ViewValue = { href: string; text?: string };
type WorkbenchView = {
	href: string;
	setTitle: (value: ViewValue) => void;
	setStatus: (value: ViewValue) => void;
	discardTab: (id: string) => void;
};

export const WorkbenchViewContext = createContext<WorkbenchView | null>(null);

export function useTabTitle(title: string | undefined) {
	const { href, setTitle } = useContext(WorkbenchViewContext) ?? {};
	useEffect(() => {
		if (href && setTitle && title) setTitle({ href, text: title });
	}, [href, setTitle, title]);
}

/** Closes the tab with this id, for a view whose content was deleted. Does nothing outside the workbench. */
export function useDiscardTab() {
	return useContext(WorkbenchViewContext)?.discardTab ?? noop;
}

function noop() {}

export function useViewStatus(status: string | undefined) {
	const { href, setStatus } = useContext(WorkbenchViewContext) ?? {};
	useEffect(() => {
		if (href && setStatus) {
			setStatus({ href, text: status });
			return () => setStatus({ href });
		}
	}, [href, setStatus, status]);
}
