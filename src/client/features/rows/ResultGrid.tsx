import { useVirtualizer } from "@tanstack/react-virtual";
import { FilterIcon } from "lucide-react";
import {
	type KeyboardEvent,
	type ReactNode,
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
import { cn } from "../../lib/utils.ts";
import { CopyValueButton } from "./CopyValueButton.tsx";
import { cellDetail, cellDisplay } from "./cell-value.ts";
import { usePhoneLayout } from "./use-phone-layout.ts";

type GridColumn = Pick<ResultColumn, "name" | "kind"> &
	Partial<Pick<ResultColumn, "type">> & {
		primaryKey?: boolean;
		foreignKey?: boolean;
	};

export type GridSelection = { row: number; column: number };

interface ResultGridProps {
	columns: readonly GridColumn[];
	rows: Value[][];
	/** Fill a height-constrained flex pane. The default scroll viewport caps at 24rem. */
	fill?: boolean;
	onEndReached?: () => void;
	sort?: Sort;
	onSortChange?: (sort: Sort | undefined) => void;
	onFilterColumn?: (column: string) => void;
	onCellSelect?: (selection: GridSelection, activate: boolean) => void;
	renderReference?: (
		row: Value[],
		column: string,
		value: ReactNode,
	) => ReactNode;
}

const gutterWidth = 44;
const headerHeight = 48;
const focus =
	"focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export function ResultGrid({
	columns,
	rows,
	fill,
	onEndReached,
	sort,
	onSortChange,
	onFilterColumn,
	onCellSelect,
	renderReference,
}: ResultGridProps) {
	const viewport = useRef<HTMLDivElement>(null);
	const table = useRef<HTMLTableElement>(null);
	const id = useId();
	const phone = usePhoneLayout();
	const rowHeight = phone ? 44 : 32;
	const widths = columns.map(({ kind }) =>
		phone && (kind === "number" || kind === "bigint" || kind === "boolean")
			? 128
			: 160,
	);
	const [selection, select] = useState<{ cell: GridSelection; sort?: Sort }>();
	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => viewport.current,
		estimateSize: () => rowHeight,
		overscan: 4,
		paddingStart: headerHeight,
		scrollPaddingStart: headerHeight,
	});
	const visible = virtualizer.getVirtualItems();
	const first = visible[0]?.index ?? 0;
	const last = visible.at(-1)?.index ?? -1;
	const rowsNearEnd = last >= 0 && last >= rows.length - 2 ? rows.length : 0;
	const loadMore = useEffectEvent(() => onEndReached?.());
	useEffect(() => {
		if (rowsNearEnd) loadMore();
	}, [rowsNearEnd]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Crossing the phone breakpoint invalidates the cached row sizes.
	useEffect(() => {
		virtualizer.measure();
	}, [rowHeight, virtualizer]);

	const candidate =
		selection?.sort?.column === sort?.column &&
		selection?.sort?.direction === sort?.direction
			? selection?.cell
			: undefined;
	const selectedRow = candidate && rows[candidate.row];
	const selectedColumn = candidate && columns[candidate.column];
	const cursor = selectedRow && selectedColumn ? candidate : undefined;
	const active = cursor ?? { row: first, column: 0 };
	const cellId = (row: number, column: number) => `${id}-${row}-${column}`;
	const selectedLabel =
		cursor &&
		selectedColumn &&
		`${selectedColumn.name} · Row ${cursor.row + 1}`;

	function selectCell(cell: GridSelection, activate: boolean) {
		select({ cell, sort });
		onCellSelect?.(cell, activate);
	}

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
		selectCell({ row, column }, event.key === "Enter");
		if (row !== active.row) virtualizer.scrollToIndex(row, { align: "auto" });
		const scroll = viewport.current;
		const header = table.current?.tHead?.rows[0]?.cells[column + 1];
		if (!scroll || !header) return;
		const left = header.offsetLeft;
		const right = left + header.offsetWidth;
		if (left < scroll.scrollLeft) scroll.scrollLeft = left;
		else if (right > scroll.scrollLeft + scroll.clientWidth) {
			scroll.scrollLeft = Math.min(left, right - scroll.clientWidth);
		}
	}

	const detail = cursor && selectedRow && selectedColumn && !onCellSelect && (
		<div className="flex items-start justify-between gap-2 rounded-md border p-2 text-sm">
			<div className="min-w-0">
				<p className="font-medium">{selectedLabel}</p>
				<pre className="whitespace-pre-wrap wrap-anywhere">
					{cellDetail(selectedRow[cursor.column] ?? null, selectedColumn.kind)}
				</pre>
			</div>
			<CopyValueButton value={selectedRow[cursor.column] ?? null} />
		</div>
	);

	return (
		<div
			className={cn("flex min-w-0 flex-col gap-2", fill && "min-h-0 flex-1")}
		>
			<div
				ref={viewport}
				className={cn(
					"overflow-auto rounded-md border",
					fill ? "min-h-0 flex-1" : "max-h-96",
				)}
			>
				<table
					ref={table}
					// biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: WAI-ARIA APG applies the grid role to native tables.
					role="grid"
					aria-readonly="true"
					aria-label="Results"
					aria-rowcount={rows.length + 1}
					aria-colcount={columns.length + 1}
					aria-describedby={onCellSelect ? `${id}-keys` : undefined}
					aria-activedescendant={
						columns.length > 0 && active.row >= first && active.row <= last
							? cellId(active.row, active.column)
							: undefined
					}
					tabIndex={0}
					onKeyDown={moveSelection}
					className={cn(
						"group w-full table-fixed text-left text-ui-sm tabular-nums",
						focus,
					)}
					style={{
						minWidth: widths.reduce(
							(total, width) => total + width,
							gutterWidth,
						),
					}}
				>
					<colgroup>
						<col style={{ width: gutterWidth }} />
						{columns.map(({ name }, index) => (
							<col
								// biome-ignore lint/suspicious/noArrayIndexKey: SQL may return duplicate column names.
								key={`${name}-${index}`}
								style={phone ? { width: widths[index] } : undefined}
							/>
						))}
					</colgroup>
					<thead className="sticky top-0 z-10 bg-muted">
						<tr aria-rowindex={1}>
							<td
								aria-hidden="true"
								className="px-2 text-right text-muted-foreground shadow-[inset_0_-1px_var(--border)]"
							>
								#
							</td>
							{columns.map(
								({ name, type, kind, primaryKey, foreignKey }, index) => {
									const direction =
										sort?.column === name ? sort.direction : undefined;
									const label = (
										<>
											<span className="block truncate font-semibold">
												{name}
												{direction && (direction === "asc" ? " ↑" : " ↓")}
											</span>
											<span className="block truncate font-mono font-normal text-muted-foreground">
												{type ?? kind}
												{primaryKey && " · PK"}
												{foreignKey && " · FK"}
											</span>
										</>
									);
									return (
										<th
											scope="col"
											// biome-ignore lint/suspicious/noArrayIndexKey: SQL may return duplicate column names.
											key={`${name}-${index}`}
											aria-label={name}
											aria-description={`${type ?? kind}${primaryKey ? ", primary key" : ""}${foreignKey ? ", foreign key" : ""}`}
											aria-sort={
												direction === "asc"
													? "ascending"
													: direction === "desc"
														? "descending"
														: undefined
											}
											className="h-12 border-l p-0 shadow-[inset_0_-1px_var(--border)]"
										>
											<div className="flex items-center">
												{onSortChange ? (
													<button
														type="button"
														className={cn(
															"h-12 min-w-0 flex-1 px-2 text-left hover:bg-accent",
															focus,
														)}
														aria-label={`Sort by ${name}`}
														onClick={() => {
															select(undefined);
															if (viewport.current)
																viewport.current.scrollTop = 0;
															onSortChange(
																direction === "desc"
																	? undefined
																	: {
																			column: name,
																			direction:
																				direction === "asc" ? "desc" : "asc",
																		},
															);
														}}
													>
														{label}
													</button>
												) : (
													<div className="min-w-0 px-2">{label}</div>
												)}
												{onFilterColumn && (
													<button
														type="button"
														className={cn(
															"grid size-11 shrink-0 place-items-center text-muted-foreground hover:bg-accent md:size-6",
															focus,
														)}
														aria-label={`Filter by ${name}`}
														onClick={() => onFilterColumn(name)}
													>
														<FilterIcon
															aria-hidden="true"
															className="size-3.5"
														/>
													</button>
												)}
											</div>
										</th>
									);
								},
							)}
						</tr>
					</thead>
					<tbody>
						{first > 0 && <tr inert style={{ height: first * rowHeight }} />}
						{visible.map(({ index, size, key }) => {
							const row = rows[index];
							if (!row) return null;
							return (
								<tr
									aria-rowindex={index + 2}
									key={key}
									style={{ height: size }}
								>
									<th
										scope="row"
										className="p-0 text-right font-normal text-muted-foreground shadow-[inset_0_-1px_var(--border)]"
									>
										{onCellSelect ? (
											<button
												type="button"
												tabIndex={-1}
												aria-label={`Inspect row ${index + 1}`}
												className={cn(
													"h-full min-h-11 w-full px-1 text-right hover:bg-accent md:min-h-8",
													focus,
												)}
												onClick={() => {
													selectCell({ row: index, column: 0 }, true);
													table.current?.focus({ preventScroll: true });
												}}
											>
												{index + 1}
											</button>
										) : (
											<span className="px-1">{index + 1}</span>
										)}
									</th>
									{columns.map(({ name, kind }, column) => {
										const value = row[column] ?? null;
										const selected =
											index === cursor?.row && column === cursor.column;
										const numeric =
											kind === "number" ||
											kind === "bigint" ||
											kind === "decimal";
										const display =
											value === null ? (
												<span className="italic text-muted-foreground">
													NULL
												</span>
											) : kind === "datetime" &&
												typeof value === "string" &&
												!Number.isNaN(Date.parse(value)) ? (
												<time dateTime={value}>{cellDisplay(value, kind)}</time>
											) : (
												cellDisplay(value, kind)
											);
										return (
											// biome-ignore lint/a11y/useAriaPropsSupportedByRole: A td inside an ARIA grid has the implicit gridcell role.
											<td
												id={cellId(index, column)}
												aria-selected={selected}
												data-selected={selected}
												data-active={
													index === active.row && column === active.column
												}
												key={cellId(index, column)}
												className={cn(
													"border-l p-0 font-mono shadow-[inset_0_-1px_var(--border)] data-[selected=true]:bg-selection group-focus-visible:data-[active=true]:outline-2 group-focus-visible:data-[active=true]:-outline-offset-2 group-focus-visible:data-[active=true]:outline-ring",
													numeric && "text-right",
												)}
											>
												{renderReference?.(row, name, display) ?? (
													<button
														type="button"
														tabIndex={-1}
														className={cn(
															"block h-full min-h-11 w-full truncate px-2 text-left hover:bg-accent md:min-h-8",
															numeric && "text-right",
															focus,
														)}
														onClick={() => {
															selectCell({ row: index, column }, true);
															table.current?.focus({ preventScroll: true });
														}}
													>
														{display}
													</button>
												)}
											</td>
										);
									})}
								</tr>
							);
						})}
						{last + 1 < rows.length && (
							<tr
								inert
								style={{ height: (rows.length - last - 1) * rowHeight }}
							/>
						)}
					</tbody>
				</table>
			</div>
			{onCellSelect && (
				<p id={`${id}-keys`} className="sr-only">
					Use the arrow keys to select a cell. Press Enter to open the row
					inspector.
				</p>
			)}
			<div
				className={onCellSelect ? "sr-only" : undefined}
				aria-live="polite"
				aria-atomic="true"
			>
				{onCellSelect ? selectedLabel : detail}
			</div>
		</div>
	);
}
