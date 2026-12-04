import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

/** Serves the API, then the built SPA from `clientDir`, falling back to index.html for client routes. */
export function withSpa(api: Hono, clientDir: string) {
	return new Hono()
		.route("/", api)
		.all("/api/*", (c) => c.notFound())
		.use("*", serveStatic({ root: clientDir }))
		.all("/assets/*", (c) => c.notFound())
		.get("*", serveStatic({ path: join(clientDir, "index.html") }));
}
