import type { ConnectionCommandDeps } from "./create-connection.ts";

/** Returns false when the user has no such connection. */
export function deleteConnection(
	deps: Pick<ConnectionCommandDeps, "repository">,
	command: { readonly userId: string; readonly id: string },
): Promise<boolean> {
	return deps.repository.remove(command.userId, command.id);
}
