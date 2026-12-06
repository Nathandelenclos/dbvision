import type { ElkNode, ElkPort } from "elkjs";
import type { Diagram, DiagramTable } from "./api.ts";

export const headerHeight = 32;
export const rowHeight = 24;
const minTableWidth = 240;
const maxTableWidth = 480;
// Approximate glyph widths of the node text, so full column types stay readable.
const monoChar = 7;
const sansChar = 8;

export function tableWidth({ schema, name, columns }: DiagramTable) {
	const header = (schema.length + name.length + 1) * sansChar + 24;
	const rows = columns.map(
		(column) =>
			(column.name.length + column.type.length) * monoChar +
			24 +
			12 +
			(column.primaryKey ? 28 : 0),
	);
	return Math.min(maxTableWidth, Math.max(minTableWidth, header, ...rows));
}

export function makeDiagramGraph({ tables, relations }: Diagram) {
	const nodes = tables.map((table, index) => {
		const id = `table-${index}`;
		const rows = new Map(table.columns.map(({ name }, index) => [name, index]));
		const ports: ElkPort[] = [];
		const width = tableWidth(table);
		return {
			node: {
				id,
				width,
				height: headerHeight + table.columns.length * rowHeight,
				layoutOptions: { "elk.portConstraints": "FIXED_POS" },
				ports,
			},
			port(column: string | undefined, side: "WEST" | "EAST") {
				const row = column === undefined ? undefined : rows.get(column);
				const id = `table-${index}-${row ?? "header"}-${side}`;
				if (!ports.some((port) => port.id === id)) {
					ports.push({
						id,
						x: side === "WEST" ? 0 : width,
						y:
							row === undefined
								? headerHeight / 2
								: headerHeight + (row + 0.5) * rowHeight,
						width: 0,
						height: 0,
						layoutOptions: { "elk.port.side": side },
					});
				}
				return id;
			},
		};
	});
	const tablesById = new Map(
		tables.map((table, index) => [`table-${index}`, table]),
	);
	const byName = new Map(
		tables.map(({ schema, name }, index) => [
			JSON.stringify([schema, name]),
			nodes[index],
		]),
	);
	const edges = relations.flatMap(({ from, to }, index) => {
		const source = byName.get(JSON.stringify([from.schema, from.table]));
		const target = byName.get(JSON.stringify([to.schema, to.table]));
		if (!source || !target) return [];
		// Each member of a composite key connects to its corresponding target column.
		return Array.from(
			{ length: Math.max(from.columns.length, to.columns.length, 1) },
			(_, pair) => ({
				id: `relation-${index}-${pair}`,
				source: source.node.id,
				target: target.node.id,
				sources: [source.port(from.columns[pair], "EAST")],
				targets: [target.port(to.columns[pair], "WEST")],
			}),
		);
	});

	const graph: ElkNode = {
		id: "diagram",
		layoutOptions: {
			"elk.algorithm": "layered",
			"elk.direction": "RIGHT",
			"elk.edgeRouting": "ORTHOGONAL",
			"elk.spacing.nodeNode": "40",
			"elk.layered.spacing.nodeNodeBetweenLayers": "72",
		},
		children: nodes.map(({ node }) => node),
		edges: edges.map(({ id, sources, targets }) => ({ id, sources, targets })),
	};
	return { graph, edges, tablesById };
}
