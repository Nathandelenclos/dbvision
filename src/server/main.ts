import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { app } from "./app.ts";
import { withSpa } from "./spa.ts";

// The built SPA. In development it does not exist: Vite serves the client and proxies /api here.
const clientDir = fileURLToPath(new URL("../../dist/client/", import.meta.url));
const server = existsSync(clientDir) ? withSpa(app, clientDir) : app;

const port = Number(process.env.PORT ?? 3000);

serve({ fetch: server.fetch, port }, (info) => {
	console.log(`DBVision listening on http://localhost:${info.port}`);
});
