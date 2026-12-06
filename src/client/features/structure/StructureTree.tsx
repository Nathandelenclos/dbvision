import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Label } from "../../components/ui/label.tsx";
import { formatNumber } from "../../lib/format.ts";
import { useDemoMode } from "../demo/index.ts";
import {
	refreshStructure,
	structureError,
	structureQuery,
	tableQuery,
} from "./api.ts";
import { ColumnKeys } from "./ColumnKeys.tsx";
import { TreeItem } from "./TreeItem.tsx";

type Scope = { userId: string; connectionId: string };

export function StructureTree({ userId, connectionId }: Scope) {
	const selected = useParams({ strict: false });
	const queryClient = useQueryClient();
	const demo = useDemoMode();
	const options = structureQuery(userId, connectionId);
	const { queryKey } = options;
	const structure = useQuery(options);
	const refresh = useMutation({
		mutationFn: () => refreshStructure(connectionId),
		onSuccess: async () => {
			await queryClient.cancelQueries({ queryKey });
			setActiveId(undefined);
			await queryClient.invalidateQueries({ queryKey });
		},
	});

	const searchId = useId();
	const headingId = useId();
	const [search, setSearch] = useState("");
	const expansionKey = `dbvision.structure.expanded.${JSON.stringify([userId, connectionId])}`;
	const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
		try {
			return JSON.parse(localStorage.getItem(expansionKey) ?? "{}") ?? {};
		} catch {
			return {};
		}
	});
	useEffect(() => {
		try {
			localStorage.setItem(expansionKey, JSON.stringify(expanded));
		} catch {
			// The tree still works when storage is disabled.
		}
	}, [expansionKey, expanded]);
	const [searchExpansion, setSearchExpansion] = useState<
		Record<string, boolean>
	>({});
	const [activeId, setActiveId] = useState<string>();
	const term = search.trim().toLowerCase();
	const schemas =
		structure.data?.schemas.flatMap((schema) => {
			if (schema.name.toLowerCase().includes(term)) return [schema];
			const tables = schema.tables.filter(({ name }) =>
				name.toLowerCase().includes(term),
			);
			return tables.length > 0 ? [{ ...schema, tables }] : [];
		}) ?? [];

	function changeSearch(value: string) {
		setSearch(value);
		setSearchExpansion({});
		setActiveId(undefined);
	}

	const active = activeId ?? JSON.stringify([schemas[0]?.name]);
	const focus = (path: string[]) => {
		const id = JSON.stringify(path);
		return { active: active === id, onFocus: () => setActiveId(id) };
	};
	const branch = (path: string[]) => {
		const id = JSON.stringify(path);
		const open = term
			? (searchExpansion[id] ?? path.length === 1)
			: typeof expanded[id] === "boolean"
				? expanded[id]
				: path.length === 1 && selected.schema === path[0];
		const setExpansion = term ? setSearchExpansion : setExpanded;
		return {
			expanded: open,
			toggle: () => setExpansion((current) => ({ ...current, [id]: !open })),
		};
	};

	return (
		<section
			className="grid min-w-0 gap-2 text-ui-sm"
			aria-labelledby={headingId}
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 id={headingId} className="text-ui font-semibold">
					Structure
				</h2>
				{demo ? (
					<p className="text-muted-foreground">Refresh is off in the demo.</p>
				) : (
					<Button
						type="button"
						size="icon-sm"
						variant="ghost"
						className="size-11 md:size-7"
						aria-label={refresh.isPending ? "Refreshing…" : "Refresh structure"}
						title={refresh.isPending ? "Refreshing…" : "Refresh structure"}
						aria-disabled={refresh.isPending}
						onClick={() => {
							if (!refresh.isPending) refresh.mutate();
						}}
					>
						<RefreshCw
							aria-hidden="true"
							className={
								refresh.isPending ? "motion-safe:animate-spin" : undefined
							}
						/>
					</Button>
				)}
			</div>
			<div className="grid gap-1">
				<Label htmlFor={searchId} className="sr-only">
					Search structure
				</Label>
				<Input
					id={searchId}
					type="search"
					placeholder="Search structure"
					className="h-11 md:h-7"
					value={search}
					onChange={(event) => changeSearch(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (event.key === "Escape") changeSearch("");
					}}
				/>
			</div>
			{refresh.isError && (
				<p role="alert" className="text-destructive">
					{structureError(refresh.error, "Could not refresh structure.")}
				</p>
			)}
			{structure.isPending && <p role="status">Loading structure…</p>}
			{structure.isError && (
				<p role="alert" className="text-destructive">
					{structureError(structure.error, "Could not load structure.")}
				</p>
			)}
			{structure.data && schemas.length === 0 && (
				<p role="status" className="text-muted-foreground">
					{term ? "No matching schemas or tables." : "No schemas found."}
				</p>
			)}
			{schemas.length > 0 && (
				// biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: The WAI-ARIA tree uses a focus-managed list.
				<ul role="tree" aria-labelledby={headingId}>
					{schemas.map(({ name: schema, tables }) => {
						const schemaBranch =
							tables.length > 0 ? branch([schema]) : undefined;
						return (
							<TreeItem
								key={schema}
								name={schema}
								level={1}
								{...focus([schema])}
								{...schemaBranch}
							>
								{schemaBranch?.expanded && (
									// biome-ignore lint/a11y/useSemanticElements: A tree branch groups list items.
									<ul role="group" className="ml-3 border-l pl-1">
										{tables.map(({ name: table, kind, estimatedRows }) => {
											const tableBranch = branch([schema, table]);
											const view = kind === "view";
											return (
												<TreeItem
													key={table}
													name={table}
													level={2}
													tableParams={{ connectionId, schema, table }}
													current={
														selected.connectionId === connectionId &&
														selected.schema === schema &&
														selected.table === table
													}
													view={view}
													description={
														view
															? "View"
															: estimatedRows != null && (
																	<span className="font-mono tabular-nums">
																		<span aria-hidden="true">
																			~{formatNumber(estimatedRows)}
																		</span>
																		<span className="sr-only">
																			About {formatNumber(estimatedRows)} rows
																		</span>
																	</span>
																)
													}
													{...focus([schema, table])}
													{...tableBranch}
												>
													{tableBranch.expanded && (
														<TableColumns
															userId={userId}
															connectionId={connectionId}
															schema={schema}
															table={table}
															focus={focus}
														/>
													)}
												</TreeItem>
											);
										})}
									</ul>
								)}
							</TreeItem>
						);
					})}
				</ul>
			)}
		</section>
	);
}

function TableColumns({
	userId,
	connectionId,
	schema,
	table,
	focus,
}: Scope & {
	schema: string;
	table: string;
	focus: (path: string[]) => { active: boolean; onFocus: () => void };
}) {
	const detail = useQuery(tableQuery(userId, connectionId, schema, table));

	if (detail.isPending)
		return (
			<p role="status" className="px-6">
				Loading columns…
			</p>
		);
	if (detail.isError) {
		return (
			<p role="alert" className="px-6 text-destructive">
				{structureError(detail.error, "Could not load columns.")}
			</p>
		);
	}
	if (detail.data.columns.length === 0)
		return (
			<p role="status" className="px-6">
				No columns found.
			</p>
		);

	const { columns, primaryKey, foreignKeys } = detail.data;
	const foreignColumns = new Set(foreignKeys.flatMap((key) => key.columns));
	return (
		// biome-ignore lint/a11y/useSemanticElements: A tree branch groups list items.
		<ul role="group" className="ml-3 border-l pl-1">
			{columns.map(({ name, type }) => (
				<TreeItem
					key={name}
					name={name}
					level={3}
					description={
						<>
							<ColumnKeys
								primary={primaryKey.includes(name)}
								foreign={foreignColumns.has(name)}
							/>
							<span className="truncate font-mono" title={type}>
								{type}
							</span>
						</>
					}
					{...focus([schema, table, name])}
				/>
			))}
		</ul>
	);
}
