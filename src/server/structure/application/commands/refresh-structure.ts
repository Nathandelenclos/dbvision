import type { ConnectionScope } from "../queries/structure.ts";

export interface StructureRefresh {
	ownsConnection: (scope: ConnectionScope) => Promise<boolean>;
	evict: (scope: ConnectionScope) => void;
}

export async function refreshStructure(
	deps: StructureRefresh,
	scope: ConnectionScope,
) {
	if (!(await deps.ownsConnection(scope))) return false;
	deps.evict(scope);
	return true;
}
