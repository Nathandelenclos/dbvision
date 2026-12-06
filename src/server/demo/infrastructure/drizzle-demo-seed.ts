import type { MetadataDatabase } from "../../db/index.ts";
import { connection, user } from "../../db/schema.ts";
import type { DemoSeed } from "../domain/demo-policy.ts";

/** Reads what the startup check of a demo looks at, for every account. */
export function readDrizzleDemoSeed(db: MetadataDatabase): DemoSeed {
	return {
		users: db.select({ id: user.id }).from(user).all().length,
		connections: db
			.select({
				engine: connection.engine,
				host: connection.host,
				port: connection.port,
				database: connection.database,
				user: connection.username,
			})
			.from(connection)
			.all(),
	};
}
