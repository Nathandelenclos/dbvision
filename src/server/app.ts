import { Hono } from "hono";
import { type Auth, requireSession } from "./auth.ts";

/** Public routes first; every other `/api/*` route requires a session. */
export function createApp(auth: Auth, isSignUpOpen: () => Promise<boolean>) {
	return (
		new Hono()
			.get("/api/health", (c) => c.json({ status: "ok" }))
			.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))
			// Lets the sign-in page hide the sign-up link once sign-up is closed.
			.get("/api/sign-up", async (c) => c.json({ open: await isSignUpOpen() }))
			.use("/api/*", requireSession(auth))
	);
}
