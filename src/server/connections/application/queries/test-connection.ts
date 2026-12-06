import type { RequireFeature } from "../../../demo/application/index.ts";
import {
	type ConnectionSettings,
	type DatabaseDriver,
	DriverError,
	type DriverErrorCode,
	driverErrorMessages,
} from "../../../target-databases/domain/port.ts";
import {
	changedTarget,
	type Engine,
	supportedTarget,
	type TargetFields,
} from "../../domain/connection.ts";
import {
	type DriverDeps,
	driverSettings,
	storedPassword,
} from "./connection-drivers.ts";

/** A failed test is a result, not an error: it carries a safe message for the engine error code. */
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
	probeDriver: (driver: DatabaseDriver) => Promise<void>;
	/** Engines that have a driver adapter. */
	supportedEngines: () => readonly Engine[];
	/** Refuses the test on a public demo, before it does anything (ADR-0019). */
	requireFeature: RequireFeature;
}

/** Tests settings that are not saved, as a form holds them. */
export async function testConnection(
	deps: Pick<
		ConnectionTestDeps,
		"createDriver" | "supportedEngines" | "probeDriver" | "requireFeature"
	>,
	{ password = null, ...fields }: TestConnection,
): Promise<ConnectionTestResult> {
	deps.requireFeature("connection-tests");
	const target = supportedTarget(fields, deps.supportedEngines());
	return test(deps, driverSettings(target, password));
}

/**
 * Tests a saved connection with the given fields changed, as its edit form holds them. The
 * stored password is reused only for the same server and user. Returns
 * undefined when the user has no such connection.
 */
export async function testSavedConnection(
	deps: ConnectionTestDeps,
	{ userId, id, password, ...changes }: TestSavedConnection,
): Promise<ConnectionTestResult | undefined> {
	deps.requireFeature("connection-tests");
	const stored = await deps.connections.find(userId, id);
	if (!stored) return undefined;
	const target = changedTarget(
		stored.connection.target,
		changes,
		password,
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
	deps: Pick<ConnectionTestDeps, "createDriver" | "probeDriver">,
	settings: ConnectionSettings,
): Promise<ConnectionTestResult> {
	let driver: DatabaseDriver | undefined;
	try {
		driver = deps.createDriver(settings);
		await deps.probeDriver(driver);
		return { ok: true };
	} catch (error) {
		if (!(error instanceof DriverError)) throw error;
		return {
			ok: false,
			error: { code: error.code, message: driverErrorMessages[error.code] },
		};
	} finally {
		void driver?.close().catch(() => {});
	}
}
