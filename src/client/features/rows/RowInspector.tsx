import { XIcon } from "lucide-react";
import type { RefObject } from "react";
import type {
	Filter,
	ResultColumn,
	Table,
	Value,
} from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetTitle,
} from "../../components/ui/sheet.tsx";
import { CopyValueButton } from "./CopyValueButton.tsx";
import { cellDetail } from "./cell-value.ts";
import {
	ForeignKeyLink,
	foreignKeyFilters,
	valueFilter,
} from "./foreign-key-link.tsx";
import type { GridSelection } from "./ResultGrid.tsx";

export function RowInspector({
	connectionId,
	detail,
	columns,
	row,
	selection,
	phone,
	gridPane,
	close,
	addFilter,
}: {
	connectionId: string;
	detail: Table;
	columns: ResultColumn[];
	row: Value[];
	selection: GridSelection;
	phone: boolean;
	gridPane: RefObject<HTMLDivElement | null>;
	close: () => void;
	addFilter?: (filter: Filter) => void;
}) {
	const column = columns[selection.column];
	const value = row[selection.column] ?? null;
	const filter = column && valueFilter(column.name, value);
	const title = `Row ${selection.row + 1}`;
	const closeButton = (
		<Button
			type="button"
			aria-label="Close row inspector"
			variant="ghost"
			size="icon"
			className="size-11 md:size-7"
			onClick={close}
		>
			<XIcon aria-hidden="true" />
		</Button>
	);
	const fields = (
		<>
			<div className="flex flex-wrap gap-2">
				<CopyValueButton
					value={Object.fromEntries(
						columns.map(({ name }, index) => [name, row[index] ?? null]),
					)}
					json
				/>
				{column && <CopyValueButton value={value} />}
				{filter && addFilter && (
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="min-h-11 md:min-h-7"
						onClick={() => addFilter(filter)}
					>
						Filter by this value
					</Button>
				)}
			</div>
			<dl className="min-w-0 divide-y">
				{columns.map(({ name, type, kind }, index) => (
					<div
						key={name}
						className={
							index === selection.column
								? "border-l-2 border-primary bg-selection px-2 py-2"
								: "px-2 py-2"
						}
					>
						<dt className="flex flex-wrap items-baseline gap-x-2 gap-y-1 wrap-anywhere">
							<span className="font-medium">{name}</span>
							<span className="font-mono text-ui-xs text-muted-foreground">
								{type}
							</span>
						</dt>
						<dd className="whitespace-pre-wrap wrap-anywhere font-mono text-ui-sm">
							{cellDetail(row[index] ?? null, kind)}
						</dd>
						{detail.foreignKeys
							.filter(({ columns }) => columns.includes(name))
							.map((key) => {
								const filters = foreignKeyFilters(key, columns, row);
								return (
									filters && (
										<dd key={key.name} className="wrap-anywhere text-ui-sm">
											<ForeignKeyLink
												connectionId={connectionId}
												reference={key.references}
												filters={filters}
											>
												{key.references.schema}.{key.references.table}
											</ForeignKeyLink>
										</dd>
									)
								);
							})}
					</div>
				))}
			</dl>
		</>
	);

	if (phone) {
		return (
			<Sheet
				open
				onOpenChange={(open) => {
					if (!open) close();
				}}
			>
				<SheetContent
					side="bottom"
					showCloseButton={false}
					aria-describedby={undefined}
					className="max-h-[75dvh] gap-3 p-3"
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						gridPane.current
							?.querySelector<HTMLElement>('[role="grid"]')
							?.focus({ preventScroll: true });
					}}
				>
					<div className="flex items-center justify-between gap-2">
						<SheetTitle>{title}</SheetTitle>
						<SheetClose asChild>{closeButton}</SheetClose>
					</div>
					{fields}
				</SheetContent>
			</Sheet>
		);
	}
	return (
		<aside
			aria-label="Row inspector"
			className="flex h-full min-w-0 flex-col gap-2 overflow-auto p-3"
		>
			<div className="flex items-center justify-between gap-2">
				<h3 className="font-semibold">{title}</h3>
				{closeButton}
			</div>
			{fields}
		</aside>
	);
}
