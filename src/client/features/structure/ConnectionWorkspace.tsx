import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Eye, MessageSquare, Network, Table2, Terminal } from "lucide-react";
import { Button } from "../../components/ui/button.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { formatNumber } from "../../lib/format.ts";
import { connectionQuery } from "../connections/index.ts";
import { useDemoMode } from "../demo/index.ts";
import { structureError, structureQuery } from "./api.ts";

const shortcuts = [
	{
		name: "SQL",
		label: "Open SQL editor",
		to: "/connections/$connectionId/sql",
		Icon: Terminal,
	},
	{
		name: "Chat",
		label: "Open chat",
		to: "/connections/$connectionId/chat",
		Icon: MessageSquare,
		needsAi: true,
	},
	{
		name: "Diagram",
		label: "Open diagram",
		to: "/connections/$connectionId/diagram",
		Icon: Network,
	},
] as const;

export function ConnectionWorkspace({
	userId,
	connectionId,
}: {
	userId: string;
	connectionId: string;
}) {
	const demo = useDemoMode();
	const connection = useQuery(connectionQuery(userId, connectionId));
	const structure = useQuery(structureQuery(userId, connectionId));
	const name = connection.data?.name;
	const tables = structure.data?.schemas.flatMap(({ name: schema, tables }) =>
		tables.map((table) => ({ schema, ...table })),
	);
	return (
		<div className="grid gap-6">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0">
					<h1 className="wrap-anywhere text-page-title font-semibold">
						{name ?? "Connection overview"}
					</h1>
					{connection.isPending && <p role="status">Loading connection…</p>}
					{connection.isError && (
						<p role="alert" className="text-destructive">
							{connection.error.message}
						</p>
					)}
				</div>
				<nav aria-label="Connection shortcuts" className="flex flex-wrap gap-2">
					{shortcuts
						.filter((shortcut) => !(demo && "needsAi" in shortcut))
						.map(({ name, label, to, Icon }) => (
							<Button
								key={to}
								asChild
								variant="outline"
								className="h-11 md:h-7"
							>
								<Link to={to} params={{ connectionId }} aria-label={label}>
									<Icon aria-hidden="true" />
									{name}
								</Link>
							</Button>
						))}
				</nav>
			</header>
			{structure.isPending && <p role="status">Loading catalog…</p>}
			{structure.isError && (
				<p role="alert" className="text-destructive">
					{structureError(structure.error, "Could not load catalog.")}
				</p>
			)}
			{tables?.length === 0 && (
				<EmptyState
					icon={Table2}
					title="No tables or views found."
					description="Tables and views this connection can read appear here."
					action={
						<Button asChild variant="outline" className="min-h-11 md:min-h-7">
							<Link
								to="/connections/$connectionId/sql"
								params={{ connectionId }}
							>
								<Terminal aria-hidden="true" />
								Open SQL editor
							</Link>
						</Button>
					}
				/>
			)}
			{tables && tables.length > 0 && (
				<table className="w-full text-left text-ui [&_td]:px-2 [&_th]:px-2 [&_tr]:border-b">
					<caption className="pb-2 text-left text-view-title font-semibold">
						Tables and views
					</caption>
					<thead className="bg-background text-muted-foreground">
						<tr>
							<th scope="col" className="py-1.5">
								Name
							</th>
							<th scope="col" className="py-1.5">
								Schema
							</th>
							<th scope="col" className="py-1.5 text-right">
								Estimated rows
							</th>
						</tr>
					</thead>
					<tbody>
						{tables.map(({ schema, name: table, kind, estimatedRows }) => {
							const view = kind === "view";
							const Icon = view ? Eye : Table2;
							return (
								<tr
									key={JSON.stringify([schema, table])}
									className="hover:bg-accent"
								>
									<th scope="row">
										<div className="flex flex-wrap items-center gap-x-2">
											<Link
												to="/connections/$connectionId/tables/$schema/$table/data"
												params={{ connectionId, schema, table }}
												className="inline-flex min-h-11 items-center gap-1.5 wrap-anywhere font-mono text-link underline-offset-2 hover:underline md:min-h-7"
											>
												<Icon
													aria-hidden="true"
													className="size-3.5 shrink-0"
												/>
												{table}
											</Link>
											{view && (
												<span className="text-ui-xs text-muted-foreground">
													View
												</span>
											)}
										</div>
									</th>
									<td className="wrap-anywhere font-mono text-muted-foreground">
										{schema}
									</td>
									<td
										aria-label={
											estimatedRows === null
												? "Estimate unavailable"
												: undefined
										}
										className="text-right font-mono tabular-nums text-muted-foreground"
									>
										{estimatedRows == null
											? "Unavailable"
											: formatNumber(estimatedRows)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			)}
		</div>
	);
}
