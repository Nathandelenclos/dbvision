import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { type Auth, requireSession } from "./auth.ts";
import type { ConnectionCommandDeps } from "./connections/application/commands/create-connection.ts";
import { connectionRoutes } from "./connections/http/routes.ts";
import { createDrizzleConnectionRepository } from "./connections/infrastructure/drizzle-connection-repository.ts";
import { createDrizzleConnectionViews } from "./connections/infrastructure/drizzle-connection-views.ts";
import type { createSecretBox } from "./crypto/secret-box.ts";
import type { MetadataDatabase } from "./db/index.ts";
import { availableEngines } from "./target-databases/infrastructure/registry.ts";

export interface AppDeps {
	auth: Auth;
	db: MetadataDatabase;
	secretBox: ReturnType<typeof createSecretBox>;
	isSignUpOpen: () => Promise<boolean>;
	/** Engines a connection may use. Defaults to the engines that have a driver adapter. */
	supportedEngines?: ConnectionCommandDeps["supportedEngines"];
}

/** Public routes first; every other `/api/*` route requires a session. */
export function createApp({
	auth,
	db,
	secretBox,
	isSignUpOpen,
	supportedEngines = availableEngines,
}: AppDeps) {
	return (
		new Hono()
			.get("/api/health", (c) => c.json({ status: "ok" }))
			.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))
			// Lets the sign-in page hide the sign-up link once sign-up is closed.
			.get("/api/sign-up", async (c) => c.json({ open: await isSignUpOpen() }))
			.use("/api/*", requireSession(auth))
			.route(
				"/api/connections",
				connectionRoutes({
					repository: createDrizzleConnectionRepository(db, secretBox),
					views: createDrizzleConnectionViews(db),
					supportedEngines,
					createId: randomUUID,
				}),
			)
	);
}

/** The API's routes, for the typed client (`hc<AppType>`). */
export type AppType = ReturnType<typeof createApp>;
