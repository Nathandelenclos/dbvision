import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Env, Hono, type Schema } from "hono";

/** Serves the API, then the built SPA from `clientDir`, falling back to index.html for client routes. */
export function withSpa<E extends Env, S extends Schema>(
	api: Hono<E, S>,
	clientDir: string,
) {
	return new Hono()
		.route("/", api)
		.all("/api/*", (c) => c.notFound())
		.all("/.well-known/*", (c) => c.notFound())
		.all("/mcp", (c) => c.notFound())
		.use("*", serveStatic({ root: clientDir }))
		.all("/assets/*", (c) => c.notFound())
		.get("*", serveStatic({ path: join(clientDir, "index.html") }));
}
