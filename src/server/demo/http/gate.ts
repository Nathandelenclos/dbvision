import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { demoLimits, isDemoRoute } from "../application/index.ts";

/**
 * Stands in front of every `/api` route of a demo (ADR-0019). It answers the listed routes
 * only, with a bounded request body, and refuses the rest before any route or session code.
 */
export function demoGate(): MiddlewareHandler {
	const bounded = bodyLimit({
		maxSize: demoLimits.maxBodyBytes,
		onError: (c) => c.json({ error: "Request body too large" }, 413),
	});
	return async (c, next) =>
		isDemoRoute(c.req.method, c.req.path)
			? bounded(c, next)
			: c.json({ error: "unavailable-in-demo" }, 403);
}
