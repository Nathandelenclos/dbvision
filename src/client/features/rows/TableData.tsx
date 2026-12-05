import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import type {
	Filter,
	Sort,
	Table,
} from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
import { driverErrorLabel } from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";
import { ChartSuggestions } from "../charts/index.ts";
import { maxQueryEntries, rowsQuery } from "./api.ts";
import { FilterBar } from "./FilterBar.tsx";
import { ResultGrid } from "./ResultGrid.tsx";

const rowCount = new Intl.NumberFormat("en");

export function TableData({
	detail,
	...target
}: {
	userId: string;
	connectionId: string;
	schema: string;
	table: string;
	detail: Table;
}) {
	const [sort, setSort] = useState<Sort>();
	const [filters, setFilters] = useState<Filter[]>([]);
	const orderBy = sort ? [sort] : [];
	for (const column of detail.primaryKey) {
		if (column !== sort?.column) orderBy.push({ column, direction: "asc" });
	}
	const query = rowsQuery(target, orderBy.slice(0, maxQueryEntries), filters);
	const result = useInfiniteQuery(query);
	const rows = useMemo(
		() => result.data?.pages.flatMap((page) => page.rows) ?? [],
		[result.data],
	);
	const columns = result.data?.pages[0]?.columns;
	// Keep the grid, and the focused sort header, mounted while a new sort loads.
	const gridColumns = useRef(columns);
	gridColumns.current = columns ?? gridColumns.current;
	const canRetry =
		!(result.error instanceof RequestError) || result.error.status >= 500;
	const errorLabel = result.isFetchNextPageError
		? "Could not load more rows."
		: "Could not load rows.";

	function loadMore() {
		if (result.hasNextPage && !result.isFetching && !result.isError) {
			void result.fetchNextPage({ cancelRefetch: false });
		}
	}

	return (
		<section aria-label="Table data" className="grid min-w-0 gap-3">
			<FilterBar columns={detail.columns} apply={setFilters} />
			{detail.primaryKey.length === 0 && (
				<p className="text-sm text-muted-foreground">
					No primary key. Row order may change between pages.
				</p>
			)}
			{orderBy.length > maxQueryEntries && (
				<p className="text-sm text-muted-foreground">
					This sort exceeds the column limit. Row order may change between
					pages.
				</p>
			)}
			{gridColumns.current && (
				<ResultGrid
					key={JSON.stringify(filters)}
					columns={gridColumns.current}
					rows={rows}
					sort={sort}
					onSortChange={setSort}
					onEndReached={loadMore}
				/>
			)}
			{result.isError && (
				<div className="flex items-center gap-2">
					<p role="alert" className="text-destructive">
						{driverErrorLabel(result.error, errorLabel)}
					</p>
					{canRetry && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => {
								if (result.isFetchNextPageError)
									void result.fetchNextPage({ cancelRefetch: false });
								else void result.refetch({ cancelRefetch: false });
							}}
						>
							Retry
						</Button>
					)}
				</div>
			)}
			<div role="status" className="text-sm text-muted-foreground">
				{result.isPending && "Loading rows…"}
				{result.isFetchingNextPage && "Loading more rows… "}
				{columns && (
					<>
						{rows.length === 0 && <p>No rows found.</p>}
						{rowCount.format(rows.length)} {rows.length === 1 ? "row" : "rows"}{" "}
						loaded
						{" · "}
						{detail.estimatedRows === null
							? "Estimated row count unknown"
							: `About ${rowCount.format(detail.estimatedRows)} rows`}
					</>
				)}
			</div>
			<ChartSuggestions
				key={`${target.schema}.${target.table}`}
				connectionId={target.connectionId}
				source={{ type: "table", schema: target.schema, name: target.table }}
			/>
		</section>
	);
}
