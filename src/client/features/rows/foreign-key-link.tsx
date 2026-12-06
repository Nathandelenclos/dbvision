import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type {
	Filter,
	ForeignKey,
	ResultColumn,
	Value,
} from "../../../server/target-databases/domain/port.ts";
import { maxQueryEntries } from "./api.ts";

export function valueFilter(column: string, value: Value): Filter | undefined {
	if (value === null) return { column, operator: "is-null" };
	if (typeof value !== "object") return { column, operator: "eq", value };
}

export function foreignKeyFilters(
	key: ForeignKey,
	columns: readonly Pick<ResultColumn, "name">[],
	row: Value[],
): Filter[] | undefined {
	const target = key.references.columns;
	if (
		!target.length ||
		target.length !== key.columns.length ||
		target.length > maxQueryEntries
	)
		return;
	const filters: Filter[] = [];
	for (const [index, column] of target.entries()) {
		const value =
			row[columns.findIndex(({ name }) => name === key.columns[index])];
		if (value === null || value === undefined) return;
		const filter = valueFilter(column, value);
		if (!filter) return;
		filters.push(filter);
	}
	return filters;
}

export function ForeignKeyLink({
	connectionId,
	reference,
	filters,
	children,
	grid,
}: {
	connectionId: string;
	reference: ForeignKey["references"];
	filters: Filter[];
	children: ReactNode;
	grid?: boolean;
}) {
	return (
		<Link
			to="/connections/$connectionId/tables/$schema/$table/data"
			params={{
				connectionId,
				schema: reference.schema,
				table: reference.table,
			}}
			search={{ filters }}
			tabIndex={grid ? -1 : undefined}
			className={
				grid
					? "block min-h-11 truncate px-2 leading-11 text-link underline hover:bg-accent focus-visible:-outline-offset-2 md:min-h-8 md:leading-8"
					: "inline-flex min-h-11 items-center text-link underline focus-visible:outline-ring md:min-h-6"
			}
		>
			{children}
		</Link>
	);
}
