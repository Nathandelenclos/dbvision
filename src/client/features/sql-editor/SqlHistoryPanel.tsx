import { useInfiniteQuery } from "@tanstack/react-query";
import { HistoryIcon } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import {
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "../../components/ui/sheet.tsx";
import { formatDateTime, formatDuration } from "../../lib/format.ts";
import { sqlHistoryQuery } from "./api.ts";

export function SqlHistoryPanel({
	userId,
	connectionId,
	onLoad,
	onCloseAutoFocus,
}: {
	userId: string;
	connectionId: string;
	onLoad: (statement: string) => void;
	onCloseAutoFocus: (event: Event) => void;
}) {
	const history = useInfiniteQuery(sqlHistoryQuery(userId, connectionId));
	const entries = history.data?.pages.flatMap((page) => page.entries) ?? [];

	return (
		<SheetContent
			side="right"
			showCloseButton={false}
			className="w-full gap-0 sm:max-w-md"
			onCloseAutoFocus={onCloseAutoFocus}
		>
			<SheetHeader className="sticky top-0 z-10 border-b bg-card">
				<div className="flex items-center justify-between gap-2">
					<SheetTitle className="text-view-title">Query history</SheetTitle>
					<SheetClose asChild>
						<Button type="button" variant="ghost" className="h-11 lg:h-7">
							Close
						</Button>
					</SheetClose>
				</div>
				<SheetDescription>
					SQL can contain sensitive text. The first 8 KiB are stored encrypted
					in your query history for the configured retention period.
				</SheetDescription>
			</SheetHeader>
			<div className="grid min-w-0 gap-2 px-4 py-2">
				<div
					role="status"
					className="text-ui-sm text-muted-foreground empty:hidden"
				>
					{history.isPending && "Loading query history…"}
					{history.isFetchingNextPage && "Loading older queries…"}
				</div>
				{history.isSuccess && entries.length === 0 && (
					<EmptyState
						role="status"
						icon={HistoryIcon}
						title="No queries yet."
						description="Queries you run on this connection are listed here."
					/>
				)}
				{history.isError && (
					<p role="alert" className="text-ui-sm text-destructive">
						Could not load query history.
					</p>
				)}
				{entries.length > 0 && (
					<ul className="divide-y">
						{entries.map(
							({ id, statement, status, durationMs, rowCount, createdAt }) => (
								<li key={id} className="grid min-w-0 gap-1 py-2">
									{statement.state === "complete" ? (
										<Button
											type="button"
											className="h-auto min-h-11 w-full min-w-0 justify-start whitespace-pre-wrap p-2 text-left lg:min-h-7"
											variant="ghost"
											onClick={() => onLoad(statement.text)}
										>
											<span className="line-clamp-4 wrap-anywhere font-mono font-normal">
												{statement.text}
											</span>
										</Button>
									) : statement.state === "truncated" ? (
										<>
											<span className="line-clamp-4 wrap-anywhere whitespace-pre-wrap font-mono">
												{statement.text}
											</span>
											<span className="text-ui-sm">
												Statement clipped to 8 KiB
											</span>
										</>
									) : (
										<span className="text-ui-sm">Statement unreadable</span>
									)}
									<p className="text-ui-sm text-muted-foreground">
										{status === "ok" ? "Succeeded" : "Failed"} ·{" "}
										{formatDuration(durationMs)}
										{rowCount !== null &&
											` · ${rowCount} ${rowCount === 1 ? "row" : "rows"}`}
										{" · "}
										<time dateTime={createdAt}>
											{formatDateTime(createdAt)}
										</time>
									</p>
								</li>
							),
						)}
					</ul>
				)}
				{history.hasNextPage && (
					<Button
						type="button"
						variant="outline"
						className="h-11 justify-self-start lg:h-7"
						disabled={history.isFetching}
						onClick={() => void history.fetchNextPage()}
					>
						Load older queries
					</Button>
				)}
			</div>
		</SheetContent>
	);
}
