import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import {
	countAccounts,
	createAuthForStartup,
	hasEmailPasswordAccount,
	isSignUpOpen,
	loadAuthSecret,
} from "./auth/auth.ts";
import { createDrizzleConnectionTargets } from "./connections/infrastructure/drizzle-connection-views.ts";
import { loadMasterKeys } from "./crypto/master-key.ts";
import { resealSecrets } from "./crypto/reseal.ts";
import { createSecretBox } from "./crypto/secret-box.ts";
import { openDatabaseForStartup } from "./db/index.ts";
import { demoModeFrom, demoStartupProblem } from "./demo/application/index.ts";
import { withSpa } from "./http/spa.ts";
import { createDrizzleGrants } from "./mcp/infrastructure/drizzle-grants.ts";
import { createUnusedClientPurge } from "./mcp/infrastructure/drizzle-unused-clients.ts";
import { startUnusedClientRetention } from "./mcp/infrastructure/retention.ts";
import { createDrizzleExecutionLog } from "./query-log/infrastructure/drizzle-execution-log.ts";
import {
	executionLogCutoff,
	executionLogDays,
	startExecutionRetention,
} from "./query-log/infrastructure/retention.ts";
import {
	dataDirectory,
	validateSqliteConfiguration,
} from "./target-databases/infrastructure/registry.ts";

validateSqliteConfiguration();
// Read once: a public demo is a different instance, not a setting to change while it runs (ADR-0019).
const demoMode = demoModeFrom(process.env.DBVISION_DEMO_MODE);
const retentionDays = executionLogDays(process.env.DBVISION_EXECUTION_LOG_DAYS);
// `/data` in the image; `./data` in development.
const dataDir = dataDirectory();
// Backs up before pending migrations, then migrates before the server listens; either failure stops startup.
const db = await openDatabaseForStartup(dataDir);
const allowSignUp = process.env.DBVISION_ALLOW_SIGNUP === "true";
if (demoMode) {
	const problem = demoStartupProblem(
		{
			accounts: await countAccounts(db),
			hasEmailPasswordAccount: hasEmailPasswordAccount(db),
			connections: createDrizzleConnectionTargets(db)(),
		},
		allowSignUp,
	);
	if (problem) throw new Error(problem);
	console.log(JSON.stringify({ event: "demo-mode-enabled" }));
} else {
	// A demo writes no execution log and registers no OAuth client, so it has nothing to sweep.
	startExecutionRetention(
		createDrizzleExecutionLog(db).purgeBatchBefore,
		retentionDays,
	);
	startUnusedClientRetention(createUnusedClientPurge(db));
}
const publicUrl = process.env.BETTER_AUTH_URL;
if (!publicUrl && !demoMode)
	console.warn("BETTER_AUTH_URL is unset. OAuth for MCP is disabled.");
// Generates or checks the key that encrypts stored secrets, so a bad key stops startup.
const { current, previous } = loadMasterKeys(dataDir, process.env);
const secretBox = createSecretBox(current, previous);
const auth = await createAuthForStartup(
	db,
	{
		secret: loadAuthSecret(dataDir, process.env.BETTER_AUTH_SECRET),
		allowSignUp,
		demoMode,
		publicUrl,
		hasMcpGrant: createDrizzleGrants(db).hasGrant,
	},
	console.warn,
);
// Rebuild the demo seed for rotation. Never open disabled-feature secrets at startup.
if (previous && !demoMode) {
	const { resealed, skipped } = resealSecrets(db.$client, secretBox);
	console.log(
		`Re-sealed ${resealed} secrets with the current master key. Remove DBVISION_PREVIOUS_MASTER_KEY and restart.`,
	);
	if (skipped > 0)
		console.log(
			`Left ${skipped} unreadable history values untouched. They stay unreadable. The retention sweep removes old statements, and owners can delete unreadable conversations.`,
		);
}
const app = createApp({
	auth,
	db,
	secretBox,
	executionHistoryCutoff: () => executionLogCutoff(retentionDays),
	allowPrivateLlmUrls: process.env.DBVISION_LLM_ALLOW_PRIVATE_URLS === "true",
	isSignUpOpen: () => isSignUpOpen(db, allowSignUp, demoMode),
	demoMode,
});

// The built SPA. In development it does not exist: Vite serves the client and proxies /api here.
const clientDir = fileURLToPath(new URL("../../dist/client/", import.meta.url));
const server = existsSync(clientDir) ? withSpa(app, clientDir) : app;

const port = Number(process.env.PORT ?? 3000);

const listener = serve({ fetch: server.fetch, port }, (info) => {
	console.log(`DBVision listening on http://localhost:${info.port}`);
});

// Node runs as PID 1 in the container, where an unhandled SIGTERM is ignored and `docker stop` ends in SIGKILL after 10 s.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.once(signal, () => {
		listener.close(() => process.exit(0));
		// Keep-alive connections would otherwise hold `close` until their timeout.
		if ("closeIdleConnections" in listener) listener.closeIdleConnections();
	});
}
