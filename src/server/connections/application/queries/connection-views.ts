import type { AiDataMode } from "../../domain/ai-data-mode.ts";
import type { Engine, SslMode } from "../../domain/connection.ts";

/** A saved connection as users see it. It says whether a password is stored, never the password. */
export interface ConnectionView {
	readonly id: string;
	readonly name: string;
	readonly aiDataMode: AiDataMode;
	readonly engine: Engine;
	readonly host: string | null;
	readonly port: number | null;
	readonly database: string | null;
	readonly user: string | null;
	readonly ssl: SslMode | null;
	readonly file: string | null;
	readonly hasPassword: boolean;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

/** Read port: connections projected for display. Another user's connection is treated as missing. */
export interface ConnectionViews {
	/** The user's connections, sorted by name. */
	list(userId: string): Promise<ConnectionView[]>;
	get(userId: string, id: string): Promise<ConnectionView | undefined>;
}

/** Read port: where every stored connection points, for all accounts. It carries no secret and no owner. */
export type ReadConnectionTargets = () => Pick<
	ConnectionView,
	"engine" | "host" | "port" | "database" | "user"
>[];

export interface ConnectionQueryDeps {
	views: ConnectionViews;
}

/** The connections of the user, sorted by name. */
export function listConnections(
	deps: ConnectionQueryDeps,
	query: { readonly userId: string },
): Promise<ConnectionView[]> {
	return deps.views.list(query.userId);
}

/** One connection of the user, or undefined when the user has no such connection. */
export function getConnection(
	deps: ConnectionQueryDeps,
	query: { readonly userId: string; readonly id: string },
): Promise<ConnectionView | undefined> {
	return deps.views.get(query.userId, query.id);
}
