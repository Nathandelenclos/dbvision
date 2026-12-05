import type { ToolConnections } from "../../tools/application/index.ts";

export function restrictToConnections(
	connections: ToolConnections,
	connectionIds: readonly string[],
): ToolConnections {
	const granted = new Set(connectionIds);
	return {
		async list(actor) {
			return (await connections.list(actor)).filter(({ id }) =>
				granted.has(id),
			);
		},
		async aiDataMode(scope) {
			if (granted.has(scope.connectionId)) return connections.aiDataMode(scope);
		},
		async listTables(scope) {
			if (granted.has(scope.connectionId)) return connections.listTables(scope);
		},
		async describeTable(scope) {
			if (granted.has(scope.connectionId))
				return connections.describeTable(scope);
		},
		async sampleRows(scope) {
			if (granted.has(scope.connectionId)) return connections.sampleRows(scope);
		},
		async runQuery(scope) {
			if (granted.has(scope.connectionId)) return connections.runQuery(scope);
		},
	};
}
