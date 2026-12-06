import { useInfiniteQuery } from "@tanstack/react-query";
import { useId } from "react";
import { Button } from "../../components/ui/button.tsx";
import { formatDateTime, formatDuration } from "../../lib/format.ts";
import { sqlHistoryQuery } from "./api.ts";

export function SqlHistoryPanel({
	userId,
	connectionId,
	onLoad,
}: {
	userId: string;
	connectionId: string;
	onLoad: (statement: string) => void;
}) {
	const id = useId();
	const history = useInfiniteQuery(sqlHistoryQuery(userId, connectionId));
	const entries = history.data?.pages.flatMap((page) => page.entries) ?? [];

	return (
		<section
			aria-labelledby={id}
			className="grid min-w-0 gap-2 rounded-md border p-3"
		>
			<h3 id={id} className="font-semibold">
				Query history
			</h3>
			<div role="status" className="text-sm text-muted-foreground">
				{history.isPending && "Loading query history…"}
				{history.isSuccess && entries.length === 0 && "No queries yet."}
				{history.isFetchingNextPage && "Loading older queries…"}
			</div>
			{history.isError && (
				<p role="alert" className="text-sm text-destructive">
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
										className="min-w-0 justify-self-start max-w-full"
										variant="outline"
										onClick={() => onLoad(statement.text)}
									>
										<span className="truncate font-mono">{statement.text}</span>
									</Button>
								) : statement.state === "truncated" ? (
									<>
										<span className="truncate font-mono text-sm">
											{statement.text}
										</span>
										<span className="text-sm">Statement clipped to 8 KiB</span>
									</>
								) : (
									<span className="text-sm">Statement unreadable</span>
								)}
								<p className="text-sm text-muted-foreground">
									{status === "ok" ? "Succeeded" : "Failed"} ·{" "}
									{formatDuration(durationMs)}
									{rowCount !== null &&
										` · ${rowCount} ${rowCount === 1 ? "row" : "rows"}`}
									{" · "}
									<time dateTime={createdAt}>{formatDateTime(createdAt)}</time>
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
					className="justify-self-start"
					disabled={history.isFetching}
					onClick={() => void history.fetchNextPage()}
				>
					Load older queries
				</Button>
			)}
		</section>
	);
}
