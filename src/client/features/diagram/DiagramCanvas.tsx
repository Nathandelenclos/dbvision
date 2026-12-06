import {
	BaseEdge,
	Controls,
	type Edge,
	type EdgeProps,
	Handle,
	MarkerType,
	type Node,
	type NodeProps,
	Position,
	ReactFlow,
	useReactFlow,
} from "@xyflow/react";
import type { ElkEdgeSection } from "elkjs";
import { useEffect, useState } from "react";
import { useTheme } from "../../lib/theme.ts";
import type { Diagram, DiagramTable } from "./api.ts";
import { headerHeight, makeDiagramGraph, rowHeight } from "./graph.ts";
import { layoutDiagram } from "./layout.ts";
import { TableLink } from "./TableLink.tsx";

type TableNode = Node<DiagramTable & { connectionId: string }, "table">;
type RelationEdge = Edge<{ path: string }, "relation">;

function TableCard({
	data,
	positionAbsoluteX,
	positionAbsoluteY,
	width = 0,
	height = 0,
}: NodeProps<TableNode>) {
	const { getViewport, setCenter } = useReactFlow();
	const { schema, name, columns, connectionId } = data;
	return (
		<>
			<Handle
				type="target"
				position={Position.Left}
				isConnectable={false}
				className="opacity-0"
			/>
			<TableLink
				connectionId={connectionId}
				schema={schema}
				table={name}
				className="pointer-events-auto block rounded-md bg-card text-card-foreground shadow-sm ring-1 ring-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				label={`${schema}.${name}`}
				onFocus={({ currentTarget }) => {
					const pane = currentTarget
						.closest(".react-flow")
						?.getBoundingClientRect();
					const card = currentTarget.getBoundingClientRect();
					if (
						pane &&
						(card.left >= pane.right ||
							card.right <= pane.left ||
							card.top >= pane.bottom ||
							card.bottom <= pane.top)
					) {
						void setCenter(
							positionAbsoluteX + width / 2,
							positionAbsoluteY + height / 2,
							{ zoom: getViewport().zoom },
						);
					}
				}}
			>
				<span
					className="flex items-center truncate rounded-t-md border-b bg-muted px-3 text-sm font-semibold"
					style={{ height: headerHeight }}
				>
					<span className="truncate" title={`${schema}.${name}`}>
						{schema}.{name}
					</span>
				</span>
				{columns.map(({ name, type, primaryKey }) => (
					<span
						key={name}
						className="flex items-center gap-2 px-3 text-xs"
						style={{ height: rowHeight }}
					>
						<span className="min-w-0 flex-1 truncate font-mono" title={name}>
							{name}
						</span>
						<span
							className="max-w-20 truncate text-muted-foreground"
							title={type}
						>
							{type}
						</span>
						{primaryKey && (
							<abbr title="Primary key" className="font-semibold">
								PK
							</abbr>
						)}
					</span>
				))}
			</TableLink>
			<Handle
				type="source"
				position={Position.Right}
				isConnectable={false}
				className="opacity-0"
			/>
		</>
	);
}

function RelationPath({ id, data, markerEnd }: EdgeProps<RelationEdge>) {
	if (!data) return null;
	return (
		<BaseEdge
			id={id}
			path={data.path}
			markerEnd={markerEnd}
			style={{ stroke: "currentColor", strokeWidth: 1.5 }}
		/>
	);
}

function pathFor({ startPoint, bendPoints = [], endPoint }: ElkEdgeSection) {
	return [startPoint, ...bendPoints, endPoint]
		.map(({ x, y }, index) => `${index === 0 ? "M" : "L"} ${x} ${y}`)
		.join(" ");
}

const nodeTypes = { table: TableCard };
const edgeTypes = { relation: RelationPath };

type Layout = { diagram: Diagram } & (
	| { nodes: TableNode[]; edges: RelationEdge[] }
	| { error: true }
);

export function DiagramCanvas({
	diagram,
	connectionId,
}: {
	diagram: Diagram;
	connectionId: string;
}) {
	const { theme } = useTheme();
	const [layout, setLayout] = useState<Layout>();

	useEffect(() => {
		const controller = new AbortController();
		const { graph, edges, tablesById } = makeDiagramGraph(diagram);

		layoutDiagram(graph, controller.signal)
			.then((positioned) => {
				if (controller.signal.aborted) return;
				const nodes =
					positioned.children?.flatMap((node): TableNode[] => {
						const table = tablesById.get(node.id);
						if (!table) return [];
						return [
							{
								id: node.id,
								type: "table",
								position: { x: node.x ?? 0, y: node.y ?? 0 },
								width: node.width,
								height: node.height,
								focusable: false,
								selectable: false,
								// Give React Flow endpoints before it measures the hidden handles.
								handles: [
									{
										type: "source",
										x: node.width ?? 0,
										y: 0,
										position: Position.Right,
									},
									{ type: "target", x: 0, y: 0, position: Position.Left },
								],
								data: { ...table, connectionId },
							},
						];
					}) ?? [];
				const routes = new Map(
					positioned.edges?.map(({ id, sections }) => [id, sections]),
				);
				setLayout({
					diagram,
					nodes,
					edges: edges.flatMap(({ id, source, target }): RelationEdge[] => {
						const sections = routes.get(id);
						if (!sections?.length) return [];
						return [
							{
								id,
								source,
								target,
								type: "relation",
								ariaLabel: "Foreign key",
								data: { path: sections.map(pathFor).join(" ") },
								markerEnd: {
									type: MarkerType.ArrowClosed,
									color: "currentColor",
								},
							},
						];
					}),
				});
			})
			.catch(() => {
				if (!controller.signal.aborted) setLayout({ diagram, error: true });
			});

		return () => controller.abort();
	}, [diagram, connectionId]);

	if (!layout || layout.diagram !== diagram)
		return <p role="status">Arranging tables…</p>;
	if ("error" in layout)
		return (
			<p role="alert">
				Could not arrange the diagram. The relations list is available below.
			</p>
		);

	return (
		<div className="h-[min(65dvh,48rem)] min-h-80 overflow-hidden rounded-lg border bg-muted/40 text-muted-foreground [&_.react-flow__controls-button:focus-visible]:outline-2 [&_.react-flow__controls-button:focus-visible]:outline-ring">
			<ReactFlow
				aria-label="Relationship diagram"
				colorMode={theme}
				nodes={layout.nodes}
				edges={layout.edges}
				nodeTypes={nodeTypes}
				edgeTypes={edgeTypes}
				nodesDraggable={false}
				nodesConnectable={false}
				nodesFocusable={false}
				edgesFocusable={false}
				elementsSelectable={false}
				disableKeyboardA11y
				fitView
				minZoom={0.05}
				panOnDrag
				zoomOnScroll
			>
				<Controls showInteractive={false} />
			</ReactFlow>
		</div>
	);
}
