import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, Eye, Table2 } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useId } from "react";
import { Button } from "../../components/ui/button.tsx";
import { cn } from "../../lib/utils.ts";

type TreeItemProps = {
	name: string;
	level: number;
	active: boolean;
	onFocus: () => void;
	expanded?: boolean;
	toggle?: () => void;
	tableParams?: { connectionId: string; schema: string; table: string };
	view?: boolean;
	current?: boolean;
	description?: ReactNode;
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
	view,
	current,
	description,
	children,
}: TreeItemProps) {
	const label = useId();
	const descriptionId = useId();
	const Chevron = expanded ? ChevronDown : ChevronRight;
	const TableIcon = view ? Eye : Table2;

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
			aria-label={tableParams ? name : undefined}
			aria-labelledby={tableParams ? undefined : label}
			aria-describedby={description ? descriptionId : undefined}
			aria-level={level}
			aria-expanded={expanded}
			aria-current={current || undefined}
			tabIndex={active ? 0 : -1}
			className="rounded outline-none focus-visible:[&>div]:outline-2 focus-visible:[&>div]:-outline-offset-2 focus-visible:[&>div]:outline-ring"
			onFocus={(event) => {
				if (event.target === event.currentTarget) onFocus();
			}}
			onClick={(event) => {
				const target = event.target;
				if (
					target instanceof Element &&
					target.closest('[role="treeitem"]') === event.currentTarget &&
					!target.closest("a, button") &&
					target.closest("[data-tree-row]")
				) {
					event.currentTarget.focus();
					if (!tableParams) toggle?.();
				}
			}}
			onKeyDown={handleKey}
		>
			<div
				data-tree-row
				className={cn(
					"flex min-h-11 min-w-0 items-center rounded hover:bg-accent md:min-h-6",
					current && "bg-selection font-semibold",
				)}
			>
				{toggle && (
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						tabIndex={-1}
						className="size-11 shrink-0 text-muted-foreground focus-visible:-outline-offset-2 md:size-6"
						aria-label={`${expanded ? "Collapse" : "Expand"} ${name}`}
						aria-expanded={expanded}
						onClick={(event) => {
							event.currentTarget.closest("li")?.focus();
							toggle();
						}}
					>
						<Chevron aria-hidden="true" />
					</Button>
				)}
				{tableParams ? (
					<Link
						to="/connections/$connectionId/tables/$schema/$table/data"
						params={tableParams}
						tabIndex={-1}
						className="flex min-h-11 min-w-11 flex-1 items-center gap-1.5 px-1 hover:underline focus-visible:-outline-offset-2 md:min-h-6 md:min-w-6"
					>
						<TableIcon
							aria-hidden="true"
							className="size-3.5 shrink-0 text-muted-foreground"
						/>
						<span className="truncate" title={name}>
							{name}
						</span>
					</Link>
				) : (
					<span
						id={label}
						className="min-w-0 flex-1 truncate px-1.5"
						title={name}
					>
						{name}
					</span>
				)}
				{description && (
					<span
						id={descriptionId}
						className="flex min-w-0 items-center gap-1.5 pr-1.5 font-normal text-muted-foreground"
					>
						{description}
					</span>
				)}
			</div>
			{children}
		</li>
	);
}
