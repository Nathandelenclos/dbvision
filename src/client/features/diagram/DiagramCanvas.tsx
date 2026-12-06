import {
	Background,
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
import { DiagramMessage } from "./DiagramMessage.tsx";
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
			<div className="pointer-events-auto overflow-hidden rounded-md border border-input bg-card text-card-foreground">
				<TableLink
					connectionId={connectionId}
					schema={schema}
					table={name}
					className="flex h-8 items-center border-b bg-accent px-3 font-semibold text-ui-sm hover:bg-selection focus-visible:-outline-offset-2"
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
								positionAbsoluteY + headerHeight / 2,
								{ zoom: getViewport().zoom },
							);
						}
					}}
				>
					<span className="truncate" title={`${schema}.${name}`}>
						{schema}.{name}
					</span>
				</TableLink>
				<ul aria-label={`Columns of ${schema}.${name}`}>
					{columns.map(({ name, type, primaryKey }) => (
						<li
							key={name}
							className="flex items-center gap-2 px-3 text-ui-xs"
							style={{ height: rowHeight }}
						>
							<span className="min-w-0 flex-1 truncate font-mono" title={name}>
								{name}
							</span>
							<span
								className="min-w-0 truncate font-mono text-muted-foreground"
								title={type}
							>
								{type}
							</span>
							{primaryKey && (
								<abbr
									title="Primary key"
									className="w-5 shrink-0 font-semibold no-underline"
								>
									PK
								</abbr>
							)}
						</li>
					))}
				</ul>
			</div>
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
			style={{ stroke: "currentColor", strokeWidth: 1.25 }}
		/>
	);
}

function pathFor({ startPoint, bendPoints = [], endPoint }: ElkEdgeSection) {
	return [startPoint, ...bendPoints, endPoint]
		.map(({ x, y }, index) => `${index === 0 ? "M" : "L"} ${x} ${y}`)
		.join(" ");
}

// React Flow reads these variables before its built-in light and dark values,
// so the canvas follows the Console tokens in both themes.
const flowTokens = [
	"[--xy-background-color:var(--muted)]",
	"[--xy-background-pattern-color:var(--border)]",
	"[--xy-controls-button-background-color:var(--card)]",
	"[--xy-controls-button-background-color-hover:var(--accent)]",
	"[--xy-controls-button-color:var(--foreground)]",
	"[--xy-controls-button-color-hover:var(--foreground)]",
	"[--xy-controls-button-border-color:var(--input)]",
	"[--xy-controls-box-shadow:none]",
	"[--xy-attribution-background-color:var(--card)]",
	// React Flow's unlayered CSS otherwise takes precedence over these utilities.
	"[&_.react-flow__controls-button]:size-11! md:[&_.react-flow__controls-button]:size-7!",
	"[&_.react-flow__attribution]:text-ui-xs! [&_.react-flow__attribution_a]:text-muted-foreground!",
	"[&_.react-flow__attribution_a]:inline-flex [&_.react-flow__attribution_a]:min-h-11 [&_.react-flow__attribution_a]:items-center md:[&_.react-flow__attribution_a]:min-h-6",
	"[&_button:focus-visible]:-outline-offset-2",
].join(" ");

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
		return <DiagramMessage kind="loading">Arranging tables…</DiagramMessage>;
	if ("error" in layout)
		return (
			<DiagramMessage kind="error">
				Could not arrange the diagram. The relations list is still available in
				the side panel.
			</DiagramMessage>
		);

	return (
		<div
			className={`relative min-h-0 flex-1 text-muted-foreground ${flowTokens}`}
		>
			<ReactFlow
				className="absolute! inset-0"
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
				<Background gap={16} size={1} />
				<Controls showInteractive={false} />
			</ReactFlow>
		</div>
	);
}
