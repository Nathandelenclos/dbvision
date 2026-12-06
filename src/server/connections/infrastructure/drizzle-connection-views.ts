import { eq, sql } from "drizzle-orm";
import type { MetadataDatabase } from "../../db/index.ts";
import { connection as table } from "../../db/schema.ts";
import type { ConnectionViews } from "../application/queries/connection-views.ts";
import { ownedConnection } from "./owned-connection.ts";

// The password column is only tested for presence, so a stored secret never leaves the database here.
const view = {
	id: table.id,
	name: table.name,
	aiDataMode: table.aiDataMode,
	engine: table.engine,
	host: table.host,
	port: table.port,
	database: table.database,
	user: table.username,
	ssl: table.ssl,
	file: table.file,
	hasPassword: sql<number>`${table.password} is not null`.mapWith(Boolean),
	createdAt: table.createdAt,
	updatedAt: table.updatedAt,
};

export function createDrizzleConnectionViews(
	db: MetadataDatabase,
): ConnectionViews {
	return {
		async list(userId) {
			return db
				.select(view)
				.from(table)
				.where(eq(table.userId, userId))
				.orderBy(table.name)
				.all();
		},

		async get(userId, id) {
			return db
				.select(view)
				.from(table)
				.where(ownedConnection(userId, id))
				.get();
		},
	};
}

/** Where every stored connection points, for all accounts. It carries no secret and no owner. */
export function readDrizzleConnectionTargets(db: MetadataDatabase) {
	return db
		.select({
			engine: table.engine,
			host: table.host,
			port: table.port,
			database: table.database,
			user: table.username,
		})
		.from(table)
		.all();
}
