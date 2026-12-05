import "@xyflow/react/dist/style.css";

import { useQuery } from "@tanstack/react-query";
import { CatchBoundary } from "@tanstack/react-router";
import { useId } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Label } from "../../components/ui/label.tsx";
import { driverErrorLabel } from "../../lib/driver-request-error.ts";
import { structureQuery } from "../structure/index.ts";
import { type Diagram, diagramQuery } from "./api.ts";
import { DiagramCanvas } from "./DiagramCanvas.tsx";
import { TableLink } from "./TableLink.tsx";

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

	return (
		<section className="grid gap-4">
			<h2 className="text-xl font-semibold">Diagram</h2>
			<div className="flex flex-wrap items-center gap-2">
				<Label htmlFor={selectId}>Schema</Label>
				<select
					id={selectId}
					className="max-w-full rounded-md border bg-background px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					value={schema === undefined ? "" : JSON.stringify(schema)}
					disabled={!structure.isSuccess}
					onChange={(event) => {
						const value = event.currentTarget.value;
						onSchemaChange(
							schemas.find(({ name }) => JSON.stringify(name) === value)?.name,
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
				</select>
			</div>
			{structure.isPending ? (
				<p role="status">Loading schemas…</p>
			) : structure.isError ? (
				<div>
					<p role="alert">
						{driverErrorLabel(structure.error, "Could not load schemas.")}
					</p>
					<Button
						type="button"
						variant="outline"
						onClick={() => void structure.refetch()}
					>
						Retry
					</Button>
				</div>
			) : count === undefined ? (
				<p role="status">
					Schema not found. Choose another schema or refresh the structure.
				</p>
			) : count > tableLimit ||
				(diagram.data?.tables.length ?? 0) > tableLimit ? (
				<p role="status">
					The diagram supports at most {tableLimit} tables. Choose a schema with
					fewer tables.
				</p>
			) : diagram.isPending ? (
				<p role="status">Loading diagram…</p>
			) : diagram.isError ? (
				<div>
					<p role="alert">
						{driverErrorLabel(diagram.error, "Could not load diagram.")}
					</p>
					<Button
						type="button"
						variant="outline"
						onClick={() => void diagram.refetch()}
					>
						Retry
					</Button>
				</div>
			) : diagram.data.tables.length === 0 ? (
				<p role="status">No tables found.</p>
			) : (
				<>
					<CatchBoundary
						getResetKey={() =>
							JSON.stringify([connectionId, schema, diagram.dataUpdatedAt])
						}
						errorComponent={() => (
							<p role="alert">
								Could not display the diagram. The relations list is available
								below.
							</p>
						)}
					>
						<DiagramCanvas diagram={diagram.data} connectionId={connectionId} />
					</CatchBoundary>
					<DiagramList diagram={diagram.data} connectionId={connectionId} />
				</>
			)}
		</section>
	);
}

function DiagramList({
	diagram,
	connectionId,
}: {
	diagram: Diagram;
	connectionId: string;
}) {
	return (
		<details className="rounded-md border p-3 text-sm wrap-anywhere">
			<summary className="cursor-pointer rounded-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
				Foreign key relations
			</summary>
			{diagram.relations.length ? (
				<ul className="mt-2 list-disc space-y-1 pl-5">
					{diagram.relations.map(({ name, from, to }, index) => (
						<li key={JSON.stringify([name, from, to, index])}>
							{name}:{" "}
							<TableLink
								connectionId={connectionId}
								schema={from.schema}
								table={from.table}
							/>{" "}
							({from.columns.join(", ")}){" → "}
							<TableLink
								connectionId={connectionId}
								schema={to.schema}
								table={to.table}
							/>{" "}
							({to.columns.join(", ")})
						</li>
					))}
				</ul>
			) : (
				<p className="mt-2">No foreign keys found.</p>
			)}
		</details>
	);
}
