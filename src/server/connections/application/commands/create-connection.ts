import type { RequireFeature } from "../../../demo/application/index.ts";
import {
	type AiDataMode,
	defaultAiDataMode,
} from "../../domain/ai-data-mode.ts";
import {
	type Engine,
	supportedTarget,
	type TargetFields,
} from "../../domain/connection.ts";
import type { ConnectionRepository } from "../../domain/connection-repository.ts";
import type { ConnectionDrivers } from "../queries/connection-drivers.ts";

export interface CreateConnection extends TargetFields {
	readonly userId: string;
	readonly name: string;
	readonly aiDataMode?: AiDataMode;
	/** Plaintext. Absent or null saves the connection without a password. */
	readonly password?: string | null;
}

export interface ConnectionCommandDeps {
	repository: ConnectionRepository;
	/** Engines that have a driver adapter. */
	supportedEngines: () => readonly Engine[];
	createId: () => string;
	/** The cached drivers: one built from a connection is stale once the connection changes. */
	drivers: Pick<ConnectionDrivers, "evict">;
	/** Refuses the command on a public demo, before it does anything (ADR-0019). */
	requireFeature: RequireFeature;
}

/** Saves a new connection for the user and returns its id. */
export async function createConnection(
	deps: ConnectionCommandDeps,
	{
		userId,
		name,
		aiDataMode = defaultAiDataMode,
		password = null,
		...fields
	}: CreateConnection,
): Promise<string> {
	deps.requireFeature("connection-changes");
	const target = supportedTarget(fields, deps.supportedEngines());
	const id = deps.createId();
	await deps.repository.add(
		{ id, userId, name, aiDataMode, target },
		// A SQLite file has no password.
		target.engine === "sqlite" ? null : password,
	);
	return id;
}
