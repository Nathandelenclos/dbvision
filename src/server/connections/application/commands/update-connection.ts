import type { AiDataMode } from "../../domain/ai-data-mode.ts";
import { changedTarget, type TargetFields } from "../../domain/connection.ts";
import type { ConnectionCommandDeps } from "./create-connection.ts";

export interface UpdateConnection extends Partial<TargetFields> {
	readonly userId: string;
	readonly id: string;
	readonly name?: string;
	readonly aiDataMode?: AiDataMode;
	/** Plaintext. Absent keeps the stored password, null removes it, a string replaces it. */
	readonly password?: string | null;
}

/**
 * Changes the given fields of a connection and keeps the others. The result must still be
 * a valid connection for its engine. The driver built from the previous settings is closed.
 * Returns false when the user has no such connection.
 */
export async function updateConnection(
	deps: Pick<
		ConnectionCommandDeps,
		"repository" | "supportedEngines" | "drivers" | "requireFeature"
	>,
	{ userId, id, name, aiDataMode, password, ...changes }: UpdateConnection,
): Promise<boolean> {
	deps.requireFeature("connection-changes");
	const updated = await deps.repository.update(userId, id, (current) => {
		const target = changedTarget(
			current.target,
			changes,
			password,
			deps.supportedEngines(),
		);
		return {
			connection: {
				...current,
				name: name ?? current.name,
				aiDataMode: aiDataMode ?? current.aiDataMode,
				target,
			},
			password: target.engine === "sqlite" ? null : password,
		};
	});
	if (updated) deps.drivers.evict(userId, id);
	return updated;
}
