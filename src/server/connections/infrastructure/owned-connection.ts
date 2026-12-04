import { and, eq, sql } from "drizzle-orm";
import { connection } from "../../db/schema.ts";

export function ownedConnection(userId: string, id: string) {
	// Unary + prevents SQLite from using the global id index before it checks the owner.
	return and(eq(connection.userId, userId), eq(sql`+${connection.id}`, id));
}
