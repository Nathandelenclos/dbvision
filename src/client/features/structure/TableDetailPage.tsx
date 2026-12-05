import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { RequestError } from "../../lib/request-error.ts";
import { structureError, tableQuery } from "./api.ts";

const rowCount = new Intl.NumberFormat("en");
const tableClass =
	"w-full text-left text-sm [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5 [&_tr]:border-b";
const captionClass = "pb-2 text-left font-semibold";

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
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		// Return keyboard focus to the content when the selected table changes.
		heading.current?.focus();
	}, []);

	return (
		<div className="grid gap-4 wrap-anywhere">
			<h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
				{schema}.{table}
			</h2>
			<nav aria-label="Table views" className="border-b">
				<Link
					to="/connections/$connectionId/tables/$schema/$table"
					params={{ connectionId, schema, table }}
					activeOptions={{ exact: true }}
					className="inline-block border-b-2 border-current px-3 py-2 text-sm font-medium"
				>
					Structure
				</Link>
			</nav>
			{detail.isPending && <p role="status">Loading table…</p>}
			{detail.isError && (
				<p role="alert" className="text-destructive">
					{detail.error instanceof RequestError && detail.error.status === 404
						? "Table not found. Refresh the structure if it was dropped."
						: structureError(detail.error, "Could not load table.")}
				</p>
			)}
			{detail.isSuccess && (
				<>
					<p role="status" className="text-sm text-muted-foreground">
						{detail.data.estimatedRows === null
							? "Estimated row count unknown"
							: `About ${rowCount.format(detail.data.estimatedRows)} rows`}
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
									<th scope="col">Nullable</th>
									<th scope="col">Default</th>
									<th scope="col">Primary key</th>
								</tr>
							</thead>
							<tbody>
								{detail.data.columns.map((column) => (
									<tr key={column.name}>
										<th scope="row">{column.name}</th>
										<td>{column.type}</td>
										<td>{column.nullable ? "Yes" : "No"}</td>
										<td>{column.default ?? "None"}</td>
										<td>
											{detail.data.primaryKey.includes(column.name)
												? "Yes"
												: "No"}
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
										<th scope="row">{index.name}</th>
										<td>{index.columns.join(", ")}</td>
										<td>{index.unique ? "Yes" : "No"}</td>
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
											<th scope="row">{name}</th>
											<td>{columns.join(", ")}</td>
											<td>
												<Link
													to="/connections/$connectionId/tables/$schema/$table"
													params={{
														connectionId,
														schema: references.schema,
														table: references.table,
													}}
													className="inline-block py-1 underline underline-offset-4"
												>
													{references.schema}.{references.table}
												</Link>
											</td>
											<td>{references.columns.join(", ")}</td>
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
