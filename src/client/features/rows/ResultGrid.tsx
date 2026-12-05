import {
	type ColumnDef,
	getCoreRowModel,
	type SortingState,
	useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
	type KeyboardEvent,
	useEffect,
	useEffectEvent,
	useId,
	useRef,
	useState,
} from "react";
import type {
	ResultColumn,
	Sort,
	Value,
} from "../../../server/target-databases/domain/port.ts";
import { cellDetail, cellDisplay } from "./cell-value.ts";

type GridColumn = Pick<ResultColumn, "name" | "kind">;

interface ResultGridProps {
	columns: readonly GridColumn[];
	rows: Value[][];
	onEndReached?: () => void;
	sort?: Sort;
	onSortChange?: (sort: Sort | undefined) => void;
}

const rowHeight = 32;
const columnWidth = 192;

export function ResultGrid({
	columns,
	rows,
	onEndReached,
	sort,
	onSortChange,
}: ResultGridProps) {
	const viewport = useRef<HTMLDivElement>(null);
	const id = useId();
	const [selection, select] = useState<{ row: number; column: number }>();
	const sortedColumn = sort
		? columns.findIndex(({ name }) => name === sort.column)
		: -1;
	const sorting: SortingState =
		sort && sortedColumn >= 0
			? [{ id: String(sortedColumn), desc: sort.direction === "desc" }]
			: [];
	const definitions: ColumnDef<Value[]>[] = columns.map(({ name }, index) => ({
		id: String(index),
		header: name,
		accessorFn: (row) => row[index],
	}));
	const table = useReactTable({
		columns: definitions,
		data: rows,
		getCoreRowModel: getCoreRowModel(),
		manualSorting: true,
		enableMultiSort: false,
		sortDescFirst: false,
		state: { sorting },
		onSortingChange: (update) => {
			const [next] = typeof update === "function" ? update(sorting) : update;
			const nextColumn = next && columns[Number(next.id)];
			select(undefined);
			if (viewport.current) viewport.current.scrollTop = 0;
			onSortChange?.(
				next && nextColumn
					? {
							column: nextColumn.name,
							direction: next.desc ? "desc" : "asc",
						}
					: undefined,
			);
		},
	});
	const model = table.getRowModel().rows;
	const virtualizer = useVirtualizer({
		count: model.length,
		getScrollElement: () => viewport.current,
		estimateSize: () => rowHeight,
		overscan: 4,
		paddingStart: rowHeight,
		scrollPaddingStart: rowHeight,
	});
	const visible = virtualizer.getVirtualItems();
	const first = visible[0]?.index ?? 0;
	const last = visible.at(-1)?.index ?? -1;
	const rowsNearEnd = last >= 0 && last >= rows.length - 2 ? rows.length : 0;
	const loadMore = useEffectEvent(() => onEndReached?.());
	useEffect(() => {
		if (rowsNearEnd) loadMore();
	}, [rowsNearEnd]);

	const selectedRow = selection && rows[selection.row];
	const selectedColumn = selection && columns[selection.column];
	const cursor = selectedRow && selectedColumn ? selection : undefined;
	const active = cursor ?? { row: first, column: 0 };
	const cellId = (row: number, column: number) => `${id}-${row}-${column}`;

	function moveSelection(event: KeyboardEvent<HTMLTableElement>) {
		if (event.target !== event.currentTarget || !rows.length || !columns.length)
			return;
		let { row, column } = active;
		switch (event.key) {
			case "ArrowUp":
				row = Math.max(0, row - 1);
				break;
			case "ArrowDown":
				row = Math.min(rows.length - 1, row + 1);
				break;
			case "ArrowLeft":
				column = Math.max(0, column - 1);
				break;
			case "ArrowRight":
				column = Math.min(columns.length - 1, column + 1);
				break;
			case "Enter":
				break;
			default:
				return;
		}
		event.preventDefault();
		select({ row, column });
		if (row !== active.row) virtualizer.scrollToIndex(row, { align: "auto" });
		const scroll = viewport.current;
		if (!scroll) return;
		const left = column * columnWidth;
		if (left < scroll.scrollLeft) scroll.scrollLeft = left;
		else if (left + columnWidth > scroll.scrollLeft + scroll.clientWidth) {
			scroll.scrollLeft = Math.min(
				left,
				left + columnWidth - scroll.clientWidth,
			);
		}
	}

	return (
		<div className="min-w-0">
			<div ref={viewport} className="max-h-96 overflow-auto rounded-md border">
				<table
					// biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: WAI-ARIA APG applies the grid role to native tables.
					role="grid"
					aria-readonly="true"
					aria-label="Results"
					aria-rowcount={rows.length + 1}
					aria-colcount={columns.length}
					aria-activedescendant={
						columns.length > 0 && active.row >= first && active.row <= last
							? cellId(active.row, active.column)
							: undefined
					}
					tabIndex={0}
					onKeyDown={moveSelection}
					className="group table-fixed text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
					style={{ width: columns.length * columnWidth }}
				>
					<thead className="sticky top-0 z-10 bg-muted">
						{table.getHeaderGroups().map(({ id, headers }) => (
							<tr aria-rowindex={1} key={id}>
								{headers.map(({ id, column }, index) => {
									const name = columns[index]?.name;
									if (name === undefined) return null;
									const direction = column.getIsSorted();
									return (
										<th
											scope="col"
											key={id}
											aria-sort={
												direction === "asc"
													? "ascending"
													: direction === "desc"
														? "descending"
														: undefined
											}
											className="h-8 truncate px-2"
										>
											{onSortChange ? (
												<button
													type="button"
													className="max-w-full truncate text-left focus-visible:outline-2 focus-visible:outline-ring"
													aria-label={`Sort by ${name}`}
													onClick={column.getToggleSortingHandler()}
												>
													{name}
													{direction && (
														<span aria-hidden="true">
															{" "}
															{direction === "asc" ? "↑" : "↓"}
														</span>
													)}
												</button>
											) : (
												name
											)}
										</th>
									);
								})}
							</tr>
						))}
					</thead>
					<tbody>
						{first > 0 && <tr inert style={{ height: first * rowHeight }} />}
						{visible.map(({ index }) => {
							const row = model[index];
							if (!row) return null;
							return (
								<tr aria-rowindex={index + 2} key={row.id}>
									{columns.map(({ kind }, column) => {
										const value = row.original[column] ?? null;
										const selected =
											index === cursor?.row && column === cursor.column;
										return (
											<td
												id={cellId(index, column)}
												aria-selected={selected}
												data-selected={selected}
												data-active={
													index === active.row && column === active.column
												}
												key={cellId(index, column)}
												className="p-0"
											>
												<button
													type="button"
													tabIndex={-1}
													className="block h-8 w-full truncate border-b px-2 text-left [[data-selected=true]>&]:bg-accent group-focus-visible:[[data-active=true]>&]:outline-2 group-focus-visible:-outline-offset-2 group-focus-visible:outline-ring"
													onClick={(event) => {
														select({ row: index, column });
														event.currentTarget
															.closest("table")
															?.focus({ preventScroll: true });
													}}
												>
													{value === null ? (
														<span className="text-muted-foreground">NULL</span>
													) : (
														cellDisplay(value, kind)
													)}
												</button>
											</td>
										);
									})}
								</tr>
							);
						})}
						{last + 1 < model.length && (
							<tr
								inert
								style={{ height: (model.length - last - 1) * rowHeight }}
							/>
						)}
					</tbody>
				</table>
			</div>
			<div aria-live="polite" aria-atomic="true">
				{cursor && selectedRow && selectedColumn && (
					<div className="mt-2 rounded-md border p-2 text-sm">
						<p className="font-medium">
							{selectedColumn.name} · Row {cursor.row + 1}
						</p>
						<pre className="whitespace-pre-wrap wrap-anywhere">
							{cellDetail(
								selectedRow[cursor.column] ?? null,
								selectedColumn.kind,
							)}
						</pre>
					</div>
				)}
			</div>
		</div>
	);
}
