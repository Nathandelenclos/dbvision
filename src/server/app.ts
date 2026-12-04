import { Hono } from "hono";
import { type Auth, requireSession } from "./auth.ts";

/** Public routes first; every other `/api/*` route requires a session. */
export function createApp(auth: Auth) {
	return new Hono()
		.get("/api/health", (c) => c.json({ status: "ok" }))
		.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))
		.use("/api/*", requireSession(auth));
}
