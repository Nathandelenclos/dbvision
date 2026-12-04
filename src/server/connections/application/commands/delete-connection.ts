import type { ConnectionCommandDeps } from "./create-connection.ts";

/** Deletes the connection and closes its driver. Returns false when the user has no such connection. */
export async function deleteConnection(
	deps: Pick<ConnectionCommandDeps, "repository" | "drivers">,
	{ userId, id }: { readonly userId: string; readonly id: string },
): Promise<boolean> {
	const deleted = await deps.repository.remove(userId, id);
	if (deleted) deps.drivers.evict(userId, id);
	return deleted;
}
