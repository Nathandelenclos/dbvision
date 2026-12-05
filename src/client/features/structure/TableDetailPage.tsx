import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { tableQuery } from "./api.ts";
import { TableDetailStatus } from "./TableDetailStatus.tsx";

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
	return (
		<div className="grid gap-4 wrap-anywhere">
			<TableDetailStatus pending={detail.isPending} error={detail.error} />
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
