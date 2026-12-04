import { supportedTarget, type TargetFields } from "../../domain/connection.ts";
import type { ConnectionCommandDeps } from "./create-connection.ts";

export interface UpdateConnection extends Partial<TargetFields> {
	readonly userId: string;
	readonly id: string;
	readonly name?: string;
	/** Plaintext. Absent keeps the stored password, null removes it, a string replaces it. */
	readonly password?: string | null;
}

/**
 * Changes the given fields of a connection and keeps the others. The result must still be
 * a valid connection for its engine. Returns false when the user has no such connection.
 */
export function updateConnection(
	deps: Pick<ConnectionCommandDeps, "repository" | "supportedEngines">,
	{ userId, id, name, password, ...changes }: UpdateConnection,
): Promise<boolean> {
	return deps.repository.update(userId, id, (current) => {
		const target = supportedTarget(
			{ ...current.target, ...changes },
			deps.supportedEngines(),
		);
		return {
			connection: { ...current, name: name ?? current.name, target },
			password: target.engine === "sqlite" ? null : password,
		};
	});
}
