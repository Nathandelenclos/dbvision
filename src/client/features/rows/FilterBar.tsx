import { PlusIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import type {
	Column,
	Filter,
} from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "../../components/ui/dialog.tsx";
import { Input } from "../../components/ui/input.tsx";
import { maxQueryEntries } from "./api.ts";

const operators = {
	eq: "Equals",
	ne: "Does not equal",
	lt: "Less than",
	lte: "Less than or equal",
	gt: "Greater than",
	gte: "Greater than or equal",
	like: "Matches LIKE pattern",
	"is-null": "Is NULL",
	"is-not-null": "Is not NULL",
} satisfies Record<Filter["operator"], string>;

export type FilterDraft = { filter: Filter; index?: number };

export function FilterBar({
	columns,
	filters,
	editor,
	setEditor,
	apply,
}: {
	columns: Column[];
	filters: Filter[];
	editor: FilterDraft | undefined;
	setEditor: (draft: FilterDraft | undefined) => void;
	apply: (filters: Filter[]) => void;
}) {
	const addButton = useRef<HTMLButtonElement>(null);
	const previousFocus = useRef<HTMLElement | null>(null);
	const disabled = !columns.length || filters.length >= maxQueryEntries;

	return (
		<fieldset className="flex min-w-0 shrink-0 flex-wrap items-center gap-2">
			<legend className="sr-only">Filters</legend>
			{filters.map((filter, index) => {
				const label = `${filter.column} · ${operators[filter.operator]}${"value" in filter ? ` · ${String(filter.value)}` : ""}`;
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: The URL can contain repeated identical filters.
						key={`${label}:${index}`}
						className="inline-flex max-w-full items-center rounded-md border border-input bg-card"
					>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="min-h-11 min-w-0 justify-start md:min-h-7"
							aria-label={`Edit filter: ${label}`}
							onClick={() => setEditor({ filter, index })}
						>
							<span className="truncate">{label}</span>
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="size-11 shrink-0 md:size-7"
							aria-label={`Remove filter: ${label}`}
							onClick={() => {
								apply(filters.filter((_, position) => position !== index));
								addButton.current?.focus();
							}}
						>
							<XIcon aria-hidden="true" />
						</Button>
					</div>
				);
			})}
			<Button
				ref={addButton}
				type="button"
				size="sm"
				variant="outline"
				className="min-h-11 md:min-h-7"
				aria-disabled={disabled}
				onClick={() => {
					const first = columns[0];
					if (!disabled && first)
						setEditor({
							filter: { column: first.name, operator: "eq", value: "" },
						});
				}}
			>
				<PlusIcon aria-hidden="true" />
				Add filter
			</Button>
			<Dialog
				open={Boolean(editor)}
				onOpenChange={(open) => {
					if (!open) setEditor(undefined);
				}}
			>
				<DialogContent
					aria-describedby={undefined}
					className="max-h-dvh overflow-auto"
					showCloseButton={false}
					onOpenAutoFocus={() => {
						previousFocus.current =
							document.activeElement instanceof HTMLElement
								? document.activeElement
								: null;
					}}
					onCloseAutoFocus={(event) => {
						event.preventDefault();
						const focus = previousFocus.current;
						if (focus?.isConnected) focus.focus();
						else addButton.current?.focus();
					}}
				>
					<DialogHeader>
						<DialogTitle>
							{editor?.index === undefined ? "Add filter" : "Edit filter"}
						</DialogTitle>
					</DialogHeader>
					{editor && (
						<FilterEditor
							columns={columns}
							filter={editor.filter}
							cancel={() => setEditor(undefined)}
							submit={(filter) => {
								const { index } = editor;
								apply(
									index === undefined
										? [...filters, filter]
										: filters.map((current, position) =>
												position === index ? filter : current,
											),
								);
								setEditor(undefined);
							}}
						/>
					)}
				</DialogContent>
			</Dialog>
		</fieldset>
	);
}

function FilterEditor({
	columns,
	filter,
	cancel,
	submit,
}: {
	columns: Column[];
	filter: Filter;
	cancel: () => void;
	submit: (filter: Filter) => void;
}) {
	const id = useId();
	const [column, setColumn] = useState(filter.column);
	const [operator, setOperator] = useState(filter.operator);
	const [value, setValue] = useState(
		"value" in filter ? String(filter.value) : "",
	);
	const compare = operator !== "is-null" && operator !== "is-not-null";
	const selectClass =
		"h-11 max-w-full rounded-md border border-input bg-background px-2 focus-visible:outline-ring md:h-8";
	const valid = columns.some(({ name }) => name === column);
	return (
		<form
			className="grid gap-3"
			onSubmit={(event) => {
				event.preventDefault();
				if (!valid) return;
				if (!compare) {
					submit({ column, operator });
				} else if (operator === "like") {
					submit({ column, operator, value });
				} else {
					const original =
						"value" in filter && String(filter.value) === value
							? filter.value
							: value;
					submit({ column, operator, value: original });
				}
			}}
		>
			<label htmlFor={`${id}-column`} className="grid gap-1">
				Column
				<select
					id={`${id}-column`}
					className={selectClass}
					value={column}
					onChange={(event) => setColumn(event.target.value)}
				>
					{!valid && <option value={column}>{column}</option>}
					{columns.map(({ name }) => (
						<option key={name}>{name}</option>
					))}
				</select>
			</label>
			<label htmlFor={`${id}-operator`} className="grid gap-1">
				Operator
				<select
					id={`${id}-operator`}
					className={selectClass}
					value={operator}
					onChange={(event) =>
						setOperator(event.target.value as Filter["operator"])
					}
				>
					{Object.entries(operators).map(([key, label]) => (
						<option key={key} value={key}>
							{label}
						</option>
					))}
				</select>
			</label>
			{compare && (
				<label htmlFor={`${id}-value`} className="grid gap-1">
					Value
					<Input
						id={`${id}-value`}
						value={value}
						onChange={(event) => setValue(event.target.value)}
						className="min-h-11 md:min-h-8"
					/>
				</label>
			)}
			<div className="flex flex-wrap justify-end gap-2">
				<Button
					type="button"
					variant="outline"
					className="min-h-11 md:min-h-7"
					onClick={cancel}
				>
					Cancel
				</Button>
				<Button type="submit" className="min-h-11 md:min-h-7" disabled={!valid}>
					Apply filter
				</Button>
			</div>
		</form>
	);
}
