import type { ReactNode } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";

const layouts = {
	editor: { panels: ["sql-editor", "sql-output"], label: "Resize SQL editor" },
	output: {
		panels: ["sql-result", "sql-chart"],
		label: "Resize result and chart",
	},
};

const storage = {
	getItem(key: string) {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	setItem(key: string, value: string) {
		try {
			localStorage.setItem(key, value);
		} catch {
			// Layout remains usable when storage is disabled.
		}
	},
};

export function SqlSplit({
	kind,
	first,
	second,
}: {
	kind: keyof typeof layouts;
	first: ReactNode;
	second: ReactNode;
}) {
	const { panels, label } = layouts[kind];
	const { defaultLayout, onLayoutChanged } = useDefaultLayout({
		id: `dbvision.layout.${kind === "editor" ? "sql-editor" : "sql-output"}`,
		panelIds: panels,
		storage,
	});
	const vertically = kind === "editor";
	const orientation = vertically ? "vertical" : "horizontal";

	if (typeof ResizeObserver === "undefined" || !window.matchMedia) {
		return (
			<div className="min-h-0 flex-1">
				{first}
				{second}
			</div>
		);
	}

	return (
		<ResizablePanelGroup
			orientation={orientation}
			className="min-h-0 flex-1 max-lg:block! max-lg:h-auto max-lg:overflow-visible!"
			defaultLayout={defaultLayout}
			onLayoutChanged={(layout, meta) => {
				if (meta.isUserInteraction) onLayoutChanged(layout, meta);
			}}
		>
			<ResizablePanel
				id={panels[0]}
				defaultSize={vertically ? "38%" : "62%"}
				minSize="22%"
				className="max-lg:overflow-visible!"
			>
				{first}
			</ResizablePanel>
			<ResizableHandle
				withHandle
				aria-label={label}
				className="hidden lg:flex"
			/>
			<ResizablePanel
				id={panels[1]}
				minSize="25%"
				className="max-lg:overflow-visible!"
			>
				{second}
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}
