import ELK from "elkjs/lib/elk.bundled.js";
import { expect, it } from "vitest";
import type { DiagramTable } from "./api.ts";
import { makeDiagramGraph, tableWidth } from "./graph.ts";

it("routes a self reference and ordered cross-schema column pairs to their actual ports", async () => {
	const table: DiagramTable = {
		schema: "sales",
		name: "orders",
		kind: "base table",
		columns: ["id", "tenant"].map((name) => ({
			name,
			type: "text",
			primaryKey: true,
		})),
	};
	const from = {
		schema: table.schema,
		table: table.name,
		columns: ["id", "tenant"],
	};
	const { graph } = makeDiagramGraph({
		tables: [table, { ...table, schema: "archive" }],
		relations: [
			{
				name: "cross",
				from,
				to: { ...from, schema: "archive", columns: ["tenant", "id"] },
			},
			{
				name: "self",
				from: { ...from, columns: ["tenant"] },
				to: { ...from, columns: ["id"] },
			},
		],
	});
	const result = await new ELK().layout(graph);
	const points = new Map(
		result.children?.flatMap((node) =>
			(node.ports ?? []).map((port) => [
				port.id,
				{ x: (node.x ?? 0) + (port.x ?? 0), y: (node.y ?? 0) + (port.y ?? 0) },
			]),
		),
	);
	expect(result.children).toHaveLength(2);
	expect(
		result.edges?.map(({ sections }) => [
			sections?.[0]?.startPoint,
			sections?.[0]?.endPoint,
		]),
	).toEqual([
		[points.get("table-0-0-EAST"), points.get("table-1-1-WEST")],
		[points.get("table-0-1-EAST"), points.get("table-1-0-WEST")],
		[points.get("table-0-1-EAST"), points.get("table-0-0-WEST")],
	]);
	expect(result.edges?.[2]?.sections?.[0]?.bendPoints?.length).toBeGreaterThan(
		1,
	);
});

it("sizes a node to its longest column and type within bounds", () => {
	const narrow: DiagramTable = {
		schema: "a",
		name: "t",
		kind: "base table",
		columns: [{ name: "id", type: "integer", primaryKey: true }],
	};
	expect(tableWidth(narrow)).toBe(240);
	const wide = {
		...narrow,
		columns: [
			{
				name: "customer_reference",
				type: "character varying(255)",
				primaryKey: false,
			},
		],
	};
	expect(tableWidth(wide)).toBeGreaterThan(240);
	const huge = {
		...narrow,
		columns: [{ name: "x".repeat(200), type: "text", primaryKey: false }],
	};
	expect(tableWidth(huge)).toBe(480);
});
