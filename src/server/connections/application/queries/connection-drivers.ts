import type { SealedSecret } from "../../../crypto/secret-box.ts";
import type {
	ExecutionOrigin,
	ExecutionScope,
} from "../../../query-log/application/index.ts";
import type {
	ConnectionSettings,
	DatabaseDriver,
	DriverFactory,
} from "../../../target-databases/domain/port.ts";
import type { ConnectionTarget } from "../../domain/connection.ts";
import type {
	StoredConnection,
	StoredConnections,
} from "../../domain/connection-repository.ts";

/** What the use cases that reach a target database need. */
export interface DriverDeps {
	connections: StoredConnections;
	/** Opens a password sealed by the secret box (ADR-0009). */
	openSecret: (sealed: SealedSecret) => string;
	createDriver: DriverFactory;
}

/** The feature a driver is opened for. */
export type DriverOrigin = ExecutionOrigin;

/** What a driver needs to reach `target`. A SQLite file has no password. */
export function driverSettings(
	target: ConnectionTarget,
	password: string | null,
): ConnectionSettings {
	return target.engine === "sqlite" ? target : { ...target, password };
}

/** The stored password in plaintext. It must not leave the use case that asked for it. */
export function storedPassword(
	deps: Pick<DriverDeps, "openSecret">,
	stored: StoredConnection,
): string | null {
	return stored.password === null ? null : deps.openSecret(stored.password);
}

/**
 * Keeps one driver per saved connection, built on first use (ADR-0010) and kept until the
 * connection is updated or deleted.
 */
export function createConnectionDrivers(
	deps: DriverDeps,
	decorate: (driver: DatabaseDriver, scope: ExecutionScope) => DatabaseDriver,
	onEvict?: (userId: string, connectionId: string) => void,
) {
	// ponytail: one entry per connection used since startup, never trimmed. Its pool closes
	// idle connections by itself. Add an idle eviction if instances come to hold thousands.
	const drivers = new Map<string, DatabaseDriver>();
	let evictions = 0;

	// Both ids in the key: a driver is never handed to a user it was not built for.
	const keyOf = (userId: string, connectionId: string) =>
		JSON.stringify([userId, connectionId]);

	return {
		/** The driver of a connection the user owns, or undefined when the user has no such connection. */
		async open(scope: ExecutionScope): Promise<DatabaseDriver | undefined> {
			const { userId, connectionId } = scope;
			for (;;) {
				const before = evictions;
				// Read on every call, cached driver or not, so ownership is always checked.
				const stored = await deps.connections.find(userId, connectionId);
				// An update or a delete ended during the read: what was read may be the old connection.
				if (before !== evictions) continue;
				if (!stored) return undefined;
				const key = keyOf(userId, connectionId);
				let driver = drivers.get(key);
				if (!driver) {
					driver = deps.createDriver(
						driverSettings(
							stored.connection.target,
							storedPassword(deps, stored),
						),
					);
					drivers.set(key, driver);
				}
				return decorate(driver, scope);
			}
		},

		/** Closes and forgets the driver of a connection, after an update or a delete. */
		evict(userId: string, connectionId: string): void {
			evictions++;
			const key = keyOf(userId, connectionId);
			const driver = drivers.get(key);
			drivers.delete(key);
			onEvict?.(userId, connectionId);
			// Not awaited: closing waits for the queries still running on the driver, and nothing
			// can be done for one that fails to close.
			driver?.close().catch(() => {});
		},
	};
}

export type ConnectionDrivers = ReturnType<typeof createConnectionDrivers>;

/** How the other slices get the driver of a saved connection. */
export type OpenDriver = ConnectionDrivers["open"];
