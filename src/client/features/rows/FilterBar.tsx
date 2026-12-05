import { useId, useRef, useState } from "react";
import type {
	Column,
	Filter,
} from "../../../server/target-databases/domain/port.ts";
import { Button } from "../../components/ui/button.tsx";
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

type DraftFilter = {
	id: number;
	column: string;
	operator: Filter["operator"];
	value: string;
};

export function FilterBar({
	columns,
	apply,
}: {
	columns: Column[];
	apply: (filters: Filter[]) => void;
}) {
	const [draft, setDraft] = useState<DraftFilter[]>([]);
	const nextId = useRef(0);
	const formId = useId();

	function update(id: number, patch: Partial<DraftFilter>) {
		setDraft((current) =>
			current.map((filter) =>
				filter.id === id ? { ...filter, ...patch } : filter,
			),
		);
	}

	return (
		<form
			className="grid gap-2"
			onSubmit={(event) => {
				event.preventDefault();
				apply(
					draft.map(({ column, operator, value }) =>
						operator === "is-null" || operator === "is-not-null"
							? { column, operator }
							: { column, operator, value },
					),
				);
			}}
		>
			{draft.map(({ id, column, operator, value }, index) => (
				<fieldset
					key={id}
					className="flex flex-wrap items-end gap-2 rounded-md border p-2"
				>
					<legend className="px-1 text-sm font-medium">
						Filter {index + 1}
					</legend>
					<label className="grid gap-1 text-sm">
						Column
						<select
							className="h-9 max-w-48 rounded-md border border-input bg-background px-2"
							value={column}
							onChange={(event) => update(id, { column: event.target.value })}
						>
							{columns.map(({ name }) => (
								<option key={name} value={name}>
									{name}
								</option>
							))}
						</select>
					</label>
					<label className="grid gap-1 text-sm">
						Operator
						<select
							className="h-9 rounded-md border border-input bg-background px-2"
							value={operator}
							onChange={(event) =>
								update(id, {
									operator: event.target.value as Filter["operator"],
								})
							}
						>
							{Object.entries(operators).map(([key, label]) => (
								<option key={key} value={key}>
									{label}
								</option>
							))}
						</select>
					</label>
					{operator !== "is-null" && operator !== "is-not-null" && (
						<label
							className="grid min-w-0 gap-1 text-sm"
							htmlFor={`${formId}-${id}-value`}
						>
							Value
							<Input
								id={`${formId}-${id}-value`}
								value={value}
								onChange={(event) => update(id, { value: event.target.value })}
							/>
						</label>
					)}
					<Button
						type="button"
						size="sm"
						variant="ghost"
						onClick={() => {
							setDraft((current) =>
								current.filter((filter) => filter.id !== id),
							);
						}}
					>
						Remove filter
					</Button>
				</fieldset>
			))}
			<div className="flex flex-wrap gap-2">
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={!columns.length || draft.length >= maxQueryEntries}
					onClick={() => {
						const first = columns[0];
						if (!first) return;
						setDraft([
							...draft,
							{
								id: nextId.current++,
								column: first.name,
								operator: "eq",
								value: "",
							},
						]);
					}}
				>
					Add filter
				</Button>
				<Button type="submit" size="sm">
					Apply filters
				</Button>
			</div>
		</form>
	);
}
