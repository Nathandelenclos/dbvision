import { Link } from "@tanstack/react-router";
import { type KeyboardEvent, type ReactNode, useId } from "react";

type TreeItemProps = {
	name: string;
	level: number;
	active: boolean;
	onFocus: () => void;
	expanded?: boolean;
	toggle?: () => void;
	tableParams?: { connectionId: string; schema: string; table: string };
	description?: string;
	children?: ReactNode;
};

export function TreeItem({
	name,
	level,
	active,
	onFocus,
	expanded,
	toggle,
	tableParams,
	description,
	children,
}: TreeItemProps) {
	const label = useId();
	const descriptionId = useId();

	function handleKey(event: KeyboardEvent<HTMLLIElement>) {
		const item = event.currentTarget;
		if (event.target !== item) return;
		const items = Array.from(
			item
				.closest('[role="tree"]')
				?.querySelectorAll<HTMLLIElement>('[role="treeitem"]') ?? [],
		);
		const index = items.indexOf(item);
		let next: HTMLLIElement | null | undefined;
		switch (event.key) {
			case "ArrowDown":
				next = items[index + 1];
				break;
			case "ArrowUp":
				next = items[index - 1];
				break;
			case "Home":
				next = items[0];
				break;
			case "End":
				next = items.at(-1);
				break;
			case "ArrowRight":
				if (expanded === false) toggle?.();
				else next = item.querySelector('[role="group"] > [role="treeitem"]');
				break;
			case "ArrowLeft":
				if (expanded) toggle?.();
				else next = item.parentElement?.closest('[role="treeitem"]');
				break;
			case "Enter":
				if (tableParams) item.querySelector("a")?.click();
				else toggle?.();
				break;
			default:
				return;
		}
		event.preventDefault();
		next?.focus();
	}

	return (
		<li
			role="treeitem"
			aria-labelledby={label}
			aria-describedby={description ? descriptionId : undefined}
			aria-level={level}
			aria-expanded={expanded}
			tabIndex={active ? 0 : -1}
			className="rounded focus-visible:[&>div]:outline-2 focus-visible:[&>div]:-outline-offset-2 focus-visible:[&>div]:outline-ring"
			onFocus={(event) => {
				if (event.target === event.currentTarget) onFocus();
			}}
			onClick={(event) => {
				const target = event.target;
				if (
					target instanceof Element &&
					target.closest('[role="treeitem"]') === event.currentTarget &&
					!target.closest("a") &&
					target.closest("[data-tree-row]")
				) {
					event.currentTarget.focus();
					toggle?.();
				}
			}}
			onKeyDown={handleKey}
		>
			<div
				data-tree-row
				className="flex min-h-8 items-center gap-2 rounded px-2 hover:bg-accent"
			>
				<span aria-hidden="true" className="w-3 shrink-0 text-muted-foreground">
					{expanded === undefined ? "" : expanded ? "▾" : "▸"}
				</span>
				{tableParams ? (
					<Link
						id={label}
						to="/connections/$connectionId/tables/$schema/$table"
						params={tableParams}
						tabIndex={-1}
						className="py-1 wrap-anywhere hover:underline"
					>
						{name}
					</Link>
				) : (
					<span id={label} className="wrap-anywhere">
						{name}
					</span>
				)}
				{description && (
					<span
						id={descriptionId}
						className="ml-auto text-xs text-muted-foreground"
					>
						{description}
					</span>
				)}
			</div>
			{children}
		</li>
	);
}
