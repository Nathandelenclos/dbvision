import { useInfiniteQuery } from "@tanstack/react-query";
import { TableIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type {
	Filter,
	Table,
} from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import { driverErrorLabel } from "../../lib/driver-request-error.ts";
import { RequestError } from "../../lib/request-error.ts";
import { ChartSuggestions } from "../charts/index.ts";
import { useDemoMode } from "../demo/index.ts";
import { useViewStatus } from "../workbench/index.ts";
import { maxQueryEntries, rowsQuery } from "./api.ts";
import { FilterBar, type FilterDraft } from "./FilterBar.tsx";
import { ForeignKeyLink, foreignKeyFilters } from "./foreign-key-link.tsx";
import { type GridSelection, ResultGrid } from "./ResultGrid.tsx";
import { RowInspector } from "./RowInspector.tsx";
import type { RowSearch } from "./row-search.ts";
import { usePhoneLayout } from "./use-phone-layout.ts";

const rowCount = new Intl.NumberFormat("en");

export function TableData({
	detail,
	search,
	onSearchChange,
	...target
}: {
	userId: string;
	connectionId: string;
	schema: string;
	table: string;
	detail: Table;
	search: RowSearch;
	onSearchChange: (search: RowSearch) => void;
}) {
	const { sort, filters = [] } = search;
	const queryScope = JSON.stringify([sort, filters]);
	const phone = usePhoneLayout();
	const demo = useDemoMode();
	const gridPane = useRef<HTMLDivElement>(null);
	const [selected, setSelected] = useState<{
		cell: GridSelection;
		scope: string;
	}>();
	const [editor, setEditor] = useState<FilterDraft>();
	const selection = selected?.scope === queryScope ? selected.cell : undefined;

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
	// Keep the grid and the focused sort header mounted while a new sort loads.
	const gridColumns = useRef(columns);
	gridColumns.current = columns ?? gridColumns.current;
	const canRetry =
		!(result.error instanceof RequestError) || result.error.status >= 500;
	const errorLabel = result.isFetchNextPageError
		? "Could not load more rows."
		: "Could not load rows.";
	const loaded = `${rowCount.format(rows.length)} ${rows.length === 1 ? "row" : "rows"} loaded`;
	const estimate =
		detail.estimatedRows === null
			? "Estimated row count unknown"
			: `About ${rowCount.format(detail.estimatedRows)} rows`;
	useViewStatus(columns ? loaded : undefined);

	function loadMore() {
		if (result.hasNextPage && !result.isFetching && !result.isError) {
			void result.fetchNextPage({ cancelRefetch: false });
		}
	}

	function applyFilters(filters: Filter[]) {
		setSelected(undefined);
		onSearchChange({ sort, filters: filters.length ? filters : undefined });
	}

	const row = selection && rows[selection.row];
	const inspector = row && selection && columns && (
		<RowInspector
			connectionId={target.connectionId}
			detail={detail}
			columns={columns}
			row={row}
			selection={selection}
			phone={phone}
			gridPane={gridPane}
			close={() => {
				setSelected(undefined);
				gridPane.current
					?.querySelector<HTMLElement>('[role="grid"]')
					?.focus({ preventScroll: true });
			}}
			addFilter={
				filters.length < maxQueryEntries
					? (filter) => applyFilters([...filters, filter])
					: undefined
			}
		/>
	);
	const canResize =
		!phone &&
		typeof ResizeObserver !== "undefined" &&
		typeof window.matchMedia === "function";
	const empty = columns !== undefined && rows.length === 0;
	const grid = gridColumns.current && (
		<ResultGrid
			key={JSON.stringify(filters)}
			fill={!empty}
			columns={gridColumns.current.map((column) => ({
				...column,
				primaryKey: detail.primaryKey.includes(column.name),
				foreignKey: detail.foreignKeys.some(({ columns }) =>
					columns.includes(column.name),
				),
			}))}
			rows={rows}
			sort={sort}
			onSortChange={(next) => {
				setSelected(undefined);
				onSearchChange({ ...search, sort: next });
			}}
			onEndReached={loadMore}
			onCellSelect={(cell, activate) => {
				if (activate || selection) setSelected({ cell, scope: queryScope });
			}}
			onFilterColumn={
				filters.length >= maxQueryEntries
					? undefined
					: (column) => {
							setEditor({ filter: { column, operator: "eq", value: "" } });
						}
			}
			renderReference={(row, column, value) => {
				for (const key of detail.foreignKeys) {
					if (!key.columns.includes(column)) continue;
					const filters = foreignKeyFilters(
						key,
						gridColumns.current ?? [],
						row,
					);
					if (filters)
						return (
							<ForeignKeyLink
								grid
								connectionId={target.connectionId}
								reference={key.references}
								filters={filters}
							>
								{value}
							</ForeignKeyLink>
						);
				}
			}}
		/>
	);
	const gridContent = (
		<>
			{grid}
			{empty && (
				<EmptyState
					icon={TableIcon}
					title="No rows found."
					description={
						filters.length > 0
							? "No row matches the current filters."
							: "This table has no rows yet."
					}
					action={
						filters.length > 0 && (
							<Button
								type="button"
								variant="outline"
								className="min-h-11 md:min-h-7"
								onClick={() => applyFilters([])}
							>
								Clear filters
							</Button>
						)
					}
				/>
			)}
		</>
	);

	return (
		<section
			aria-label="Table data"
			className="flex min-h-0 min-w-0 flex-1 flex-col gap-2"
		>
			<FilterBar
				columns={detail.columns}
				filters={filters}
				editor={editor}
				setEditor={setEditor}
				apply={applyFilters}
			/>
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
			<div className="flex min-h-40 min-w-0 flex-1">
				{canResize ? (
					<ResizablePanelGroup orientation="horizontal">
						<ResizablePanel id="data-grid" minSize={200}>
							<div ref={gridPane} className="flex h-full min-w-0 flex-col">
								{gridContent}
							</div>
						</ResizablePanel>
						{inspector && (
							<>
								<ResizableHandle withHandle aria-label="Resize row inspector" />
								<ResizablePanel
									id="row-inspector"
									defaultSize={300}
									minSize={200}
									maxSize="50%"
								>
									{inspector}
								</ResizablePanel>
							</>
						)}
					</ResizablePanelGroup>
				) : (
					<>
						<div ref={gridPane} className="flex min-w-0 flex-1 flex-col">
							{gridContent}
						</div>
						{inspector &&
							(phone ? (
								inspector
							) : (
								<div className="w-72 border-l">{inspector}</div>
							))}
					</>
				)}
			</div>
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
							className="min-h-11 md:min-h-7"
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
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-t pt-2">
				<div role="status" className="text-sm text-muted-foreground">
					{result.isPending && "Loading rows…"}
					{result.isFetchingNextPage && "Loading more rows… "}
					{columns && <>{`${loaded} · ${estimate}`}</>}
				</div>
				{result.hasNextPage && !result.isFetchNextPageError && (
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="min-h-11 md:min-h-7"
						aria-disabled={result.isFetching}
						onClick={loadMore}
					>
						Load more
					</Button>
				)}
			</div>
			{demo ? (
				<p className="text-ui-sm text-muted-foreground">
					Chart suggestions need an AI key, which the demo does not have.
				</p>
			) : (
				<ChartSuggestions
					connectionId={target.connectionId}
					source={{ type: "table", schema: target.schema, name: target.table }}
				/>
			)}
		</section>
	);
}
