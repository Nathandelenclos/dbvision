import "@xyflow/react/dist/style.css";

import { useQuery } from "@tanstack/react-query";
import { CatchBoundary } from "@tanstack/react-router";
import { PanelRight } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Label } from "../../components/ui/label.tsx";
import { NativeSelect } from "../../components/ui/native-select.tsx";
import { driverErrorLabel } from "../../lib/driver-request-error.ts";
import { structureQuery } from "../structure/index.ts";
import { diagramQuery } from "./api.ts";
import { DiagramCanvas } from "./DiagramCanvas.tsx";
import { DiagramMessage } from "./DiagramMessage.tsx";
import { DiagramPanel } from "./DiagramPanel.tsx";

const tableLimit = 100;

export function DiagramPage({
	userId,
	connectionId,
	schema,
	onSchemaChange,
}: {
	userId: string;
	connectionId: string;
	schema: string | undefined;
	onSchemaChange: (schema: string | undefined) => void;
}) {
	const selectId = useId();
	const panelId = useId();
	const headingId = useId();
	// Open by default only where it leaves the canvas wide enough to read.
	const [panelOpen, setPanelOpen] = useState(
		() => window.matchMedia?.("(width >= 96rem)").matches ?? true,
	);
	const structure = useQuery(structureQuery(userId, connectionId));
	const schemas = structure.data?.schemas ?? [];
	const selected = schemas.find(({ name }) => name === schema);
	const count =
		schema === undefined
			? schemas.reduce((sum, { tables }) => sum + tables.length, 0)
			: selected?.tables.length;
	const diagram = useQuery({
		...diagramQuery(userId, connectionId, schema),
		enabled: structure.isSuccess && count !== undefined && count <= tableLimit,
	});

	const allSchemas =
		schema === undefined ? undefined : (
			<Button
				type="button"
				variant="outline"
				className="h-11 md:h-7"
				onClick={() => onSchemaChange(undefined)}
			>
				Show all schemas
			</Button>
		);
	const tooManyTables =
		(count ?? 0) > tableLimit ||
		(diagram.data?.tables.length ?? 0) > tableLimit;
	const panelDiagram =
		structure.isSuccess &&
		count !== undefined &&
		!tooManyTables &&
		diagram.isSuccess &&
		diagram.data.tables.length > 0
			? diagram.data
			: undefined;
	const filterVisible =
		schemas.length > 1 || (schema !== undefined && !selected);

	return (
		<section
			aria-labelledby={headingId}
			className="flex min-h-96 flex-1 flex-col bg-card"
		>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-1.5">
				<h1 id={headingId} className="text-view-title font-semibold">
					Diagram
				</h1>
				{filterVisible && (
					<div className="grid min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
						<Label htmlFor={selectId} className="text-ui">
							Schema
						</Label>
						<NativeSelect
							id={selectId}
							className="truncate"
							value={schema === undefined ? "" : JSON.stringify(schema)}
							disabled={!structure.isSuccess}
							onChange={(event) => {
								const value = event.currentTarget.value;
								onSchemaChange(
									schemas.find(({ name }) => JSON.stringify(name) === value)
										?.name,
								);
							}}
						>
							<option value="">All schemas</option>
							{schema !== undefined && !selected && (
								<option value={JSON.stringify(schema)} disabled>
									{schema}
								</option>
							)}
							{schemas.map(({ name }) => (
								<option key={name} value={JSON.stringify(name)}>
									{name}
								</option>
							))}
						</NativeSelect>
					</div>
				)}
				{diagram.data && (
					<p className="text-ui-sm text-muted-foreground">
						{plural(diagram.data.tables.length, "table")} ·{" "}
						{plural(diagram.data.relations.length, "relation")}
					</p>
				)}
				{panelDiagram && (
					<Button
						type="button"
						variant="outline"
						className="ml-auto h-11 md:h-7"
						aria-expanded={panelOpen}
						aria-controls={panelId}
						onClick={() => setPanelOpen((open) => !open)}
					>
						<PanelRight aria-hidden />
						Relations
					</Button>
				)}
			</div>
			<div className="flex min-h-0 flex-1 flex-col md:flex-row">
				<div className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted">
					{structure.isPending ? (
						<DiagramMessage kind="loading">Loading schemas…</DiagramMessage>
					) : structure.isError ? (
						<DiagramMessage
							kind="error"
							action={
								<Button
									type="button"
									variant="outline"
									className="h-11 md:h-7"
									onClick={() => void structure.refetch()}
								>
									Retry
								</Button>
							}
						>
							{driverErrorLabel(structure.error, "Could not load schemas.")}
						</DiagramMessage>
					) : count === undefined ? (
						<DiagramMessage kind="empty" action={allSchemas}>
							Schema not found. Choose another schema or refresh the structure.
						</DiagramMessage>
					) : tooManyTables ? (
						<DiagramMessage kind="empty">
							The diagram supports at most {tableLimit} tables. Choose a schema
							with fewer tables.
						</DiagramMessage>
					) : diagram.isPending ? (
						<DiagramMessage kind="loading">Loading diagram…</DiagramMessage>
					) : diagram.isError ? (
						<DiagramMessage
							kind="error"
							action={
								<Button
									type="button"
									variant="outline"
									className="h-11 md:h-7"
									onClick={() => void diagram.refetch()}
								>
									Retry
								</Button>
							}
						>
							{driverErrorLabel(diagram.error, "Could not load diagram.")}
						</DiagramMessage>
					) : diagram.data.tables.length === 0 ? (
						<DiagramMessage kind="empty" action={allSchemas}>
							No tables found.
						</DiagramMessage>
					) : (
						<CatchBoundary
							getResetKey={() =>
								JSON.stringify([connectionId, schema, diagram.dataUpdatedAt])
							}
							errorComponent={() => (
								<DiagramMessage kind="error">
									Could not display the diagram. The relations list is available
									in the side panel.
								</DiagramMessage>
							)}
						>
							<DiagramCanvas
								diagram={diagram.data}
								connectionId={connectionId}
							/>
						</CatchBoundary>
					)}
				</div>
				{panelDiagram && (
					<DiagramPanel
						id={panelId}
						hidden={!panelOpen}
						diagram={panelDiagram}
						connectionId={connectionId}
					/>
				)}
			</div>
		</section>
	);
}

function plural(count: number, noun: string) {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
