import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Label } from "../../components/ui/label.tsx";
import {
	getStructure,
	getTable,
	refreshStructure,
	structureError,
} from "./api.ts";
import { TreeItem } from "./TreeItem.tsx";

type Scope = { userId: string; connectionId: string };

export function StructureTree({ userId, connectionId }: Scope) {
	const queryClient = useQueryClient();
	const queryKey = ["structure", userId, connectionId] as const;
	const structure = useQuery({
		queryKey,
		queryFn: ({ signal }) => getStructure(connectionId, signal),
		staleTime: Infinity,
	});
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
	const [expanded, setExpanded] = useState<Record<string, boolean>>({});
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
			: (expanded[id] ?? false);
		const setExpansion = term ? setSearchExpansion : setExpanded;
		return {
			expanded: open,
			toggle: () => setExpansion((current) => ({ ...current, [id]: !open })),
		};
	};

	return (
		<section className="grid gap-3 text-sm" aria-labelledby={headingId}>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 id={headingId} className="text-base font-semibold">
					Structure
				</h2>
				<Button
					type="button"
					size="sm"
					variant="outline"
					aria-disabled={refresh.isPending}
					onClick={() => {
						if (!refresh.isPending) refresh.mutate();
					}}
				>
					{refresh.isPending ? "Refreshing…" : "Refresh structure"}
				</Button>
			</div>
			<div className="grid gap-1">
				<Label htmlFor={searchId}>Search structure</Label>
				<Input
					id={searchId}
					type="search"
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
										{tables.map(({ name: table, kind }) => {
											const tableBranch = branch([schema, table]);
											const href = `/connections/${encodeURIComponent(connectionId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}`;
											return (
												<TreeItem
													key={table}
													name={table}
													level={2}
													href={href}
													description={kind === "view" ? "View" : undefined}
													{...focus([schema, table])}
													{...tableBranch}
												>
													{tableBranch.expanded && (
														<TableColumns
															connectionId={connectionId}
															queryKey={queryKey}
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
	connectionId,
	queryKey,
	schema,
	table,
	focus,
}: {
	connectionId: string;
	queryKey: readonly ["structure", string, string];
	schema: string;
	table: string;
	focus: (path: string[]) => { active: boolean; onFocus: () => void };
}) {
	const detail = useQuery({
		queryKey: [...queryKey, "tables", schema, table],
		queryFn: ({ signal }) => getTable(connectionId, schema, table, signal),
		staleTime: Infinity,
	});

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

	return (
		// biome-ignore lint/a11y/useSemanticElements: A tree branch groups list items.
		<ul role="group" className="ml-3 border-l pl-1">
			{detail.data.columns.map(({ name }) => (
				<TreeItem
					key={name}
					name={name}
					level={3}
					{...focus([schema, table, name])}
				/>
			))}
		</ul>
	);
}
