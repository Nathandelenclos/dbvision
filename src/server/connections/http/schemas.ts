// Imports only zod and the connections slice's public API (types and `aiDataModes`), so the client form validates with the same schemas.
import { z } from "zod";
import { aiDataModes } from "../application/index.ts";

const name = z.string().trim().min(1).max(100);
const aiDataMode = z.enum(aiDataModes);
const serverEngine = z.enum(["postgres", "mysql", "mssql"]);
const engine = z.enum([...serverEngine.options, "sqlite"]);
const ssl = z.enum(["disable", "require", "verify-full"]);
const serverFields = {
	host: z
		.string()
		.trim()
		.pipe(z.union([z.hostname(), z.ipv6()])),
	port: z.int().min(1).max(65535),
	database: z.string().min(1),
	user: z.string().min(1),
};
const file = z
	.string()
	.min(1)
	.refine((path) => !path.includes("\0"));
const password = z.string().nullable();

const serverTarget = z.object({
	engine: serverEngine,
	...serverFields,
	ssl: ssl.optional(),
	password: password.optional(),
});
const sqliteTarget = z.object({ engine: z.literal("sqlite"), file });

/** Server engines require host, port, database and user; SQLite requires a file. */
export const createConnectionSchema = z.discriminatedUnion("engine", [
	serverTarget.extend({ name, aiDataMode: aiDataMode.optional() }),
	sqliteTarget.extend({ name, aiDataMode: aiDataMode.optional() }),
]);

/** Settings to test before they are saved: a connection without its name. */
export const testConnectionSchema = z.discriminatedUnion("engine", [
	serverTarget,
	sqliteTarget,
]);

/**
 * Only the fields to change. The server checks the result against the rules of its engine.
 * `password` absent keeps the stored one, null removes it, a string replaces it.
 */
export const updateConnectionSchema = z
	.object({
		name,
		aiDataMode,
		engine,
		...serverFields,
		ssl,
		file,
		password,
	})
	.partial();

/**
 * The fields of a saved connection to change for one test, as its edit form holds them.
 * `password` absent reuses the saved password for the same server and login, null without a password, a string with it.
 */
export const testSavedConnectionSchema = updateConnectionSchema.omit({
	name: true,
	aiDataMode: true,
});

/** A connection as the API returns it. There is no password field: `hasPassword` replaces it. */
export const connectionResponseSchema = z.object({
	id: z.string(),
	name: z.string(),
	aiDataMode,
	engine,
	host: z.string().nullable(),
	port: z.number().nullable(),
	database: z.string().nullable(),
	user: z.string().nullable(),
	ssl: ssl.nullable(),
	file: z.string().nullable(),
	hasPassword: z.boolean(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
