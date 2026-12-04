import {
	type ConnectionSettings,
	DriverError,
	type DriverErrorCode,
} from "../../../target-databases/domain/port.ts";
import {
	type Engine,
	supportedTarget,
	type TargetFields,
} from "../../domain/connection.ts";
import {
	type DriverDeps,
	driverSettings,
	storedPassword,
} from "./connection-drivers.ts";

/** A failed test is a result, not an error: it carries the engine's own message. */
export type ConnectionTestResult =
	| { readonly ok: true }
	| {
			readonly ok: false;
			readonly error: {
				readonly code: DriverErrorCode;
				readonly message: string;
			};
	  };

export interface TestConnection extends TargetFields {
	/** Plaintext. Absent or null tests without a password. */
	readonly password?: string | null;
}

export interface TestSavedConnection extends Partial<TargetFields> {
	readonly userId: string;
	readonly id: string;
	/** Plaintext. Absent tests with the stored password, null without one, a string with it. */
	readonly password?: string | null;
}

export interface ConnectionTestDeps extends DriverDeps {
	/** Engines that have a driver adapter. */
	supportedEngines: () => readonly Engine[];
}

// Longer than the time a driver gives a server to accept a connection (10 s for PostgreSQL),
// so the driver's own error comes first. This one is for a server that accepts and then
// never answers.
const testTimeoutMs = 15_000;

/** Tests settings that are not saved, as a form holds them. */
export async function testConnection(
	deps: Pick<ConnectionTestDeps, "createDriver" | "supportedEngines">,
	{ password = null, ...fields }: TestConnection,
): Promise<ConnectionTestResult> {
	const target = supportedTarget(fields, deps.supportedEngines());
	return test(deps, driverSettings(target, password));
}

/**
 * Tests a saved connection with the given fields changed, as its edit form holds them. The
 * stored password is used unless one is given, so the browser never needs it. Returns
 * undefined when the user has no such connection.
 */
export async function testSavedConnection(
	deps: ConnectionTestDeps,
	{ userId, id, password, ...changes }: TestSavedConnection,
): Promise<ConnectionTestResult | undefined> {
	const stored = await deps.connections.find(userId, id);
	if (!stored) return undefined;
	const target = supportedTarget(
		{ ...stored.connection.target, ...changes },
		deps.supportedEngines(),
	);
	// Unsealed only when the test needs it: no password was given and the engine takes one.
	const usesStored = password === undefined && target.engine !== "sqlite";
	return test(
		deps,
		driverSettings(
			target,
			usesStored ? storedPassword(deps, stored) : (password ?? null),
		),
	);
}

/** Runs the test on a driver of its own, closed whatever the outcome. */
async function test(
	deps: Pick<DriverDeps, "createDriver">,
	settings: ConnectionSettings,
): Promise<ConnectionTestResult> {
	const driver = deps.createDriver(settings);
	let timer: NodeJS.Timeout | undefined;
	try {
		await Promise.race([
			driver.test(),
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() =>
						reject(
							new DriverError(
								"timeout",
								`The database did not answer within ${testTimeoutMs / 1000} seconds.`,
							),
						),
					testTimeoutMs,
				);
			}),
		]);
		return { ok: true };
	} catch (error) {
		// Only what a driver reports about the database is shown. Any other error is a bug,
		// and its message may hold the settings, password included.
		if (!(error instanceof DriverError)) throw error;
		return { ok: false, error: { code: error.code, message: error.message } };
	} finally {
		clearTimeout(timer);
		// Not awaited: a driver stuck on its server may never finish closing.
		driver.close().catch(() => {});
	}
}
