import type { OpenDriver } from "../../connections/application/index.ts";
import type { DatabaseStructure } from "../../target-databases/domain/port.ts";
import type {
	ConnectionScope,
	StructureReadScope,
} from "../application/queries/structure.ts";

const maxEntries = 100;

const keyOf = ({ userId, connectionId }: ConnectionScope) =>
	JSON.stringify([userId, connectionId]);

export function createStructureCache(openDriver: OpenDriver) {
	// shortcut: the driver port loads the whole catalog; split introspection if large catalogs need incremental loading.
	const entries = new Map<string, Promise<DatabaseStructure>>();
	let evictions = 0;

	async function openCatalog({
		origin = "explorer",
		...scope
	}: StructureReadScope) {
		const key = keyOf(scope);
		for (;;) {
			const before = evictions;
			// Opening a saved driver checks current ownership, including on cache hits.
			const driver = await openDriver({ ...scope, origin });
			if (before !== evictions) continue;
			if (!driver) return undefined;

			const cached = entries.get(key);
			if (cached) {
				entries.delete(key);
				entries.set(key, cached);
				return { driver, catalog: cached, before };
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
			return { driver, catalog, before };
		}
	}

	return {
		async getStructure(scope: StructureReadScope) {
			return (await openCatalog(scope))?.catalog;
		},
		async getStructureWithDriver(scope: ConnectionScope) {
			for (;;) {
				const target = await openCatalog(scope);
				if (!target) return undefined;
				const structure = await target.catalog;
				// An update or delete can evict the driver while introspection is running.
				if (target.before === evictions)
					return { structure, driver: target.driver };
			}
		},
		evict(scope: ConnectionScope) {
			evictions++;
			entries.delete(keyOf(scope));
		},
	};
}
