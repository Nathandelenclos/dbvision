import type { UseQueryResult } from "@tanstack/react-query";
import {
	CheckIcon,
	CircleAlertIcon,
	ListChecksIcon,
	MessagesSquareIcon,
} from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import { ConfirmDialog } from "../../components/ui/confirm-dialog.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { cn } from "../../lib/utils.ts";
import type { SavedConnection } from "../connections/index.ts";
import type { ConversationSummary } from "./api.ts";
import { CodeBlock } from "./CodeBlock.tsx";
import {
	modeSummary,
	rowsLabel,
	rowsSharedInMode,
	type Step,
	stepLabel,
} from "./steps.ts";

const heading = "text-ui-sm font-semibold text-muted-foreground";

export function ChatLoadError({
	children,
	retry,
}: {
	children: string;
	retry: () => void;
}) {
	return (
		<div className="space-y-2">
			<p role="alert" className="text-destructive">
				{children}
			</p>
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="min-h-11 md:min-h-7"
				onClick={retry}
			>
				Try again
			</Button>
		</div>
	);
}

/** What the assistant can see, its latest steps and the saved conversations. */
export function ChatContext({
	aiDataMode,
	steps,
	list,
	activeId,
	activeTitle,
	locked,
	open,
	remove,
	removalFailed,
}: {
	aiDataMode: SavedConnection["aiDataMode"];
	steps: Step[];
	list: UseQueryResult<ConversationSummary[]>;
	activeId?: string;
	activeTitle?: string;
	locked: boolean;
	open: (id?: string) => void;
	remove: (id: string) => void;
	removalFailed: boolean;
}) {
	return (
		<aside
			aria-label="Chat context"
			className="flex h-full min-h-0 flex-col overflow-y-auto bg-card"
		>
			<section className="space-y-1 border-b p-3">
				<h2 className={heading}>What the assistant can see</h2>
				<p>{modeSummary[aiDataMode]}</p>
			</section>
			<section className="space-y-1.5 border-b p-3">
				<h2 className={heading}>Latest answer</h2>
				{steps.length === 0 ? (
					<EmptyState
						className="px-0 py-4"
						icon={ListChecksIcon}
						title="No steps yet."
						description="They appear when the assistant reads the schema or runs a query."
					/>
				) : (
					<>
						<ul className="space-y-1">
							{steps.map(({ name, sql, rowCount, errorCode }, index) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: Steps have no IDs and are listed in call order.
								<li key={index} className="min-w-0 space-y-1">
									<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
										{errorCode ? (
											<CircleAlertIcon
												aria-hidden="true"
												className="size-3.5 shrink-0 text-destructive"
											/>
										) : (
											<CheckIcon
												aria-hidden="true"
												className="size-3.5 shrink-0 text-success"
											/>
										)}
										<span>{stepLabel(name)}</span>
										{rowCount !== undefined && (
											<span className="text-muted-foreground">
												{rowsLabel(rowCount)} returned
											</span>
										)}
										{errorCode && (
											<span className="text-destructive">Failed</span>
										)}
									</div>
									{sql && <CodeBlock>{sql}</CodeBlock>}
								</li>
							))}
						</ul>
						<p className="text-muted-foreground">
							Rows this mode would share for these steps:{" "}
							<span className="font-semibold text-foreground">
								{rowsSharedInMode(aiDataMode, steps)}
							</span>
						</p>
					</>
				)}
			</section>
			<section className="space-y-2 p-3">
				<h2 className={heading}>Conversations</h2>
				<Button
					type="button"
					size="sm"
					variant="outline"
					className="min-h-11 md:min-h-7"
					disabled={locked}
					onClick={() => open()}
				>
					New conversation
				</Button>
				{list.isPending && <p role="status">Loading conversations…</p>}
				{list.isError && (
					<ChatLoadError retry={() => void list.refetch()}>
						Could not load conversations.
					</ChatLoadError>
				)}
				{list.data?.length === 0 && (
					<EmptyState
						className="px-0 py-4"
						icon={MessagesSquareIcon}
						title="No saved conversations."
						description="Send a message to start one. It is saved here."
					/>
				)}
				{list.data && list.data.length > 0 && (
					<ul className="space-y-0.5">
						{list.data.map(({ id, title }) => (
							<li key={id}>
								<Button
									type="button"
									variant="ghost"
									aria-pressed={id === activeId}
									disabled={locked}
									onClick={() => {
										if (id !== activeId) open(id);
									}}
									className={cn(
										"h-auto min-h-11 w-full justify-start rounded-md border-l-2 border-transparent px-2 py-1 text-left font-normal whitespace-normal wrap-anywhere md:min-h-7",
										id === activeId &&
											"border-primary bg-selection font-semibold hover:bg-selection",
									)}
								>
									{title}
								</Button>
							</li>
						))}
					</ul>
				)}
				{activeId && (
					<ConfirmDialog
						trigger={
							<Button
								type="button"
								size="sm"
								variant="outline"
								className="min-h-11 md:min-h-7"
								disabled={locked}
							>
								Delete conversation
							</Button>
						}
						title={
							activeTitle ? `Delete “${activeTitle}”?` : "Delete conversation?"
						}
						description="The conversation and its answers are removed. This cannot be undone."
						confirmLabel="Delete"
						onConfirm={() => remove(activeId)}
					/>
				)}
				{removalFailed && (
					<p role="alert" className="text-destructive">
						Could not delete the conversation. Try again.
					</p>
				)}
			</section>
		</aside>
	);
}
