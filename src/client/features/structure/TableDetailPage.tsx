import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { Badge } from "../../components/ui/badge.tsx";
import { formatNumber } from "../../lib/format.ts";
import { tableQuery } from "./api.ts";
import { ColumnKeys } from "./ColumnKeys.tsx";
import { TableDetailStatus } from "./TableDetailStatus.tsx";

const tableClass =
	"w-full text-left text-ui [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:py-1 [&_thead]:bg-background [&_thead]:text-muted-foreground [&_tr]:border-b";
const captionClass = "pb-2 text-left text-view-title font-semibold";
const blank = (
	<span aria-hidden="true" className="text-muted-foreground">
		–
	</span>
);

export function TableDetailPage({
	userId,
	connectionId,
	schema,
	table,
}: {
	userId: string;
	connectionId: string;
	schema: string;
	table: string;
}) {
	const detail = useQuery(tableQuery(userId, connectionId, schema, table));
	const foreignColumns = new Set(
		detail.data?.foreignKeys.flatMap(({ columns }) => columns),
	);
	return (
		<div className="grid min-w-0 gap-4 wrap-anywhere">
			<TableDetailStatus pending={detail.isPending} error={detail.error} />
			{detail.isSuccess && (
				<>
					<p
						role="status"
						className="flex flex-wrap items-center gap-2 text-ui font-medium"
					>
						{detail.data.kind === "view" && (
							<Badge variant="outline">View</Badge>
						)}
						<span>
							{detail.data.estimatedRows === null
								? "Estimated row count unknown"
								: `About ${formatNumber(detail.data.estimatedRows)} rows`}
						</span>
					</p>
					{detail.data.columns.length === 0 ? (
						<p>No columns found.</p>
					) : (
						<table className={tableClass}>
							<caption className={captionClass}>Columns</caption>
							<thead>
								<tr>
									<th scope="col">Name</th>
									<th scope="col">Type</th>
									<th scope="col">Not null</th>
									<th scope="col">Default</th>
									<th scope="col">Keys</th>
								</tr>
							</thead>
							<tbody>
								{detail.data.columns.map((column) => (
									<tr key={column.name}>
										<th scope="row" className="font-mono font-medium">
											{column.name}
										</th>
										<td className="font-mono text-muted-foreground">
											{column.type}
										</td>
										<td
											aria-label={column.nullable ? "Nullable" : "Not nullable"}
										>
											{column.nullable ? (
												blank
											) : (
												<Check
													aria-hidden="true"
													className="size-3.5 text-success"
												/>
											)}
										</td>
										<td
											aria-label={
												column.default === null ? "No default" : undefined
											}
											className="font-mono"
										>
											{column.default ?? blank}
										</td>
										<td
											aria-label={
												!detail.data.primaryKey.includes(column.name) &&
												!foreignColumns.has(column.name)
													? "No key"
													: undefined
											}
										>
											<span className="flex flex-wrap gap-1">
												{detail.data.primaryKey.includes(column.name) ||
												foreignColumns.has(column.name) ? (
													<ColumnKeys
														primary={detail.data.primaryKey.includes(
															column.name,
														)}
														foreign={foreignColumns.has(column.name)}
													/>
												) : (
													blank
												)}
											</span>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
					{detail.data.indexes.length === 0 ? (
						<p>No indexes found.</p>
					) : (
						<table className={tableClass}>
							<caption className={captionClass}>Indexes</caption>
							<thead>
								<tr>
									<th scope="col">Name</th>
									<th scope="col">Columns</th>
									<th scope="col">Unique</th>
								</tr>
							</thead>
							<tbody>
								{detail.data.indexes.map((index) => (
									<tr key={index.name}>
										<th scope="row" className="font-mono font-medium">
											{index.name}
										</th>
										<td className="font-mono">{index.columns.join(", ")}</td>
										<td aria-label={index.unique ? "Unique" : "Not unique"}>
											{index.unique ? (
												<Check
													aria-hidden="true"
													className="size-3.5 text-success"
												/>
											) : (
												blank
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
					{detail.data.foreignKeys.length === 0 ? (
						<p>No foreign keys found.</p>
					) : (
						<table className={tableClass}>
							<caption className={captionClass}>Foreign keys</caption>
							<thead>
								<tr>
									<th scope="col">Name</th>
									<th scope="col">Columns</th>
									<th scope="col">Referenced table</th>
									<th scope="col">Referenced columns</th>
								</tr>
							</thead>
							<tbody>
								{detail.data.foreignKeys.map(
									({ name, columns, references }) => (
										// Names alone can repeat (SQLite derives them), so key on the whole link.
										<tr
											key={JSON.stringify([
												name,
												columns,
												references.schema,
												references.table,
											])}
										>
											<th scope="row" className="font-mono font-medium">
												{name}
											</th>
											<td className="font-mono">{columns.join(", ")}</td>
											<td>
												<Link
													to="/connections/$connectionId/tables/$schema/$table"
													params={{
														connectionId,
														schema: references.schema,
														table: references.table,
													}}
													className="inline-flex min-h-11 items-center font-mono text-link underline underline-offset-2 md:min-h-6"
												>
													{references.schema}.{references.table}
												</Link>
											</td>
											<td className="font-mono">
												{references.columns.join(", ")}
											</td>
										</tr>
									),
								)}
							</tbody>
						</table>
					)}
				</>
			)}
		</div>
	);
}
