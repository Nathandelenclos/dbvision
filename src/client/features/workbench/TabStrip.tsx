import { Link } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import { cn } from "../../lib/utils.ts";
import type { WorkbenchTab } from "./tabs.ts";
import { useWorkbenchTabs } from "./useWorkbenchTabs.ts";

export type TabStripHandle = {
	userId: string;
	connectionId: string;
	discard: (id: string) => void;
};

export function TabStrip({
	userId,
	connectionId,
	active,
	title,
	ref,
	focusView,
}: {
	userId: string;
	connectionId: string;
	active?: WorkbenchTab;
	title?: string;
	ref: Ref<TabStripHandle>;
	focusView: () => void;
}) {
	const { tabs, close, discard } = useWorkbenchTabs(
		userId,
		connectionId,
		active,
		title,
	);
	useImperativeHandle(ref, () => ({ userId, connectionId, discard }));
	const strip = useRef<HTMLElement>(null);

	useEffect(() => {
		const name =
			title ??
			tabs.find(({ id }) => id === active?.id)?.title ??
			active?.title ??
			"Connection workspace";
		document.title = `${name} | DBVision`;
	}, [active, title, tabs]);

	useEffect(() => {
		if (!active) return;
		strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({
			block: "nearest",
			inline: "nearest",
		});
	}, [active]);

	if (tabs.length === 0) return null;
	return (
		<nav
			ref={strip}
			aria-label="Open tabs"
			className="shrink-0 overflow-x-auto border-b bg-background"
		>
			<ul className="flex w-max min-w-full">
				{tabs.map((tab) => {
					const current = tab.id === active?.id;
					return (
						<li
							key={tab.id}
							className={cn(
								"flex min-w-0 items-center border-r border-t-2 border-t-transparent pr-1",
								current && "border-t-primary bg-card",
							)}
						>
							<Link
								to={tab.href}
								href={tab.href}
								aria-label={`${tab.title} tab`}
								aria-current={current ? "page" : undefined}
								activeOptions={{
									exact: true,
									explicitUndefined: true,
									includeHash: true,
								}}
								className={cn(
									"flex h-11 min-w-0 max-w-64 items-center px-3 text-ui-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:-outline-offset-2 md:h-8",
									current && "font-semibold text-foreground",
								)}
								title={tab.title}
							>
								<span className="truncate">{tab.title}</span>
							</Link>
							<Button
								type="button"
								variant="ghost"
								size="icon-xs"
								className="size-11 text-muted-foreground focus-visible:-outline-offset-2 md:size-6"
								aria-label={`Close ${tab.title}`}
								onClick={({ currentTarget }) => {
									const next = close(tab.id);
									const item = currentTarget.closest("li");
									const sibling =
										next &&
										(item?.nextElementSibling ?? item?.previousElementSibling);
									const link = sibling ? sibling.querySelector("a") : null;
									if (link) link.focus();
									else focusView();
								}}
							>
								<XIcon aria-hidden="true" />
							</Button>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
