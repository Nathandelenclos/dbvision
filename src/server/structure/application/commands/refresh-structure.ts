import type { RequireFeature } from "../../../demo/application/index.ts";
import type { ConnectionScope } from "../queries/structure.ts";

export interface StructureRefresh {
	ownsConnection: (scope: ConnectionScope) => Promise<boolean>;
	evict: (scope: ConnectionScope) => void;
	/** Refuses the refresh on a public demo, before it does anything (ADR-0019). */
	requireFeature: RequireFeature;
}

export async function refreshStructure(
	deps: StructureRefresh,
	scope: ConnectionScope,
) {
	deps.requireFeature("structure-refresh");
	if (!(await deps.ownsConnection(scope))) return false;
	deps.evict(scope);
	return true;
}
