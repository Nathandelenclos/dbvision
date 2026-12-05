import type { OpenDriver } from "../../connections/application/index.ts";
import type { DatabaseStructure } from "../../target-databases/domain/port.ts";
import type { ConnectionScope } from "../application/queries/structure.ts";

const maxEntries = 100;

const keyOf = ({ userId, connectionId }: ConnectionScope) =>
	JSON.stringify([userId, connectionId]);

export function createStructureCache(openDriver: OpenDriver) {
	// shortcut: the driver port loads the whole catalog; split introspection if large catalogs need incremental loading.
	const entries = new Map<string, Promise<DatabaseStructure>>();
	let evictions = 0;

	return {
		async getStructure(scope: ConnectionScope) {
			const key = keyOf(scope);
			for (;;) {
				const before = evictions;
				// Opening a saved driver checks current ownership, including on cache hits.
				const driver = await openDriver({ ...scope, origin: "explorer" });
				if (before !== evictions) continue;
				if (!driver) return undefined;

				const cached = entries.get(key);
				if (cached) {
					entries.delete(key);
					entries.set(key, cached);
					return cached;
				}

				const catalog = driver.introspect().catch((error: unknown) => {
					if (entries.get(key) === catalog) entries.delete(key);
					throw error;
				});
				entries.set(key, catalog);
				if (entries.size > maxEntries) {
					const oldest = entries.keys().next();
					if (!oldest.done) entries.delete(oldest.value);
				}
				return catalog;
			}
		},
		evict(scope: ConnectionScope) {
			evictions++;
			entries.delete(keyOf(scope));
		},
	};
}
