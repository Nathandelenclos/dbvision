import { randomUUID } from "node:crypto";
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { Hono } from "hono";
import { type Auth, protectMcp, requireSession } from "./auth/auth.ts";
import { approveMcpConsent, oauthClientExists } from "./auth/mcp-consent.ts";
import { chartRoutes } from "./charts/http/routes.ts";
import { proposeChartsWithAiSdk } from "./charts/infrastructure/ai-sdk-propose-charts.ts";
import { selectTable } from "./charts/infrastructure/table-select.ts";
import { chatRoutes } from "./chat/http/routes.ts";
import { streamChatWithAiSdk } from "./chat/infrastructure/ai-sdk-chat.ts";
import { createDrizzleConversationRepository } from "./chat/infrastructure/drizzle-conversation-repository.ts";
import type { ConnectionCommandDeps } from "./connections/application/commands/create-connection.ts";
import { createConnectionDrivers } from "./connections/application/queries/connection-drivers.ts";
import { connectionRoutes, engineRoutes } from "./connections/http/routes.ts";
import { createDrizzleConnectionRepository } from "./connections/infrastructure/drizzle-connection-repository.ts";
import { createDrizzleConnectionViews } from "./connections/infrastructure/drizzle-connection-views.ts";
import { probeDriver } from "./connections/infrastructure/probe-driver.ts";
import type { createSecretBox } from "./crypto/secret-box.ts";
import type { MetadataDatabase } from "./db/index.ts";
import { diagramRoutes } from "./diagram/http/routes.ts";
import { requireLlm } from "./llm/application/index.ts";
import { llmSettingsRoutes } from "./llm/http/routes.ts";
import { createCompatibleEndpoint } from "./llm/infrastructure/compatible-endpoint.ts";
import { createConfiguredLanguageModel } from "./llm/infrastructure/configured-model.ts";
import { createDrizzleLlmSettings } from "./llm/infrastructure/drizzle-llm-settings.ts";
import { testProvider } from "./llm/infrastructure/test-provider.ts";
import { mcpClientRoutes } from "./mcp/http/clients.ts";
import { createMcpServerHandler } from "./mcp/http/server.ts";
import { createDrizzleGrants } from "./mcp/infrastructure/drizzle-grants.ts";
import { queryRoutes } from "./query/http/routes.ts";
import {
	auditedDriver,
	recordExecution,
} from "./query-log/application/index.ts";
import { executionRoutes } from "./query-log/http/routes.ts";
import { createDrizzleExecutionLog } from "./query-log/infrastructure/drizzle-execution-log.ts";
import { executionLogCutoff } from "./query-log/infrastructure/retention.ts";
import { rowsRoutes } from "./rows/http/routes.ts";
import { sqlAssistantRoutes } from "./sql-assistant/http/routes.ts";
import { generateSqlWithAiSdk } from "./sql-assistant/infrastructure/ai-sdk-generate-sql.ts";
import { structureRoutes } from "./structure/http/routes.ts";
import { createStructureCache } from "./structure/infrastructure/structure-cache.ts";
import type { DriverFactory } from "./target-databases/domain/port.ts";
import {
	availableEngines,
	createDriver as createEngineDriver,
} from "./target-databases/infrastructure/registry.ts";
import { createToolConnections } from "./tools/infrastructure/connections.ts";

export interface AppDeps {
	auth: Auth;
	db: MetadataDatabase;
	secretBox: ReturnType<typeof createSecretBox>;
	isSignUpOpen: () => Promise<boolean>;
	executionHistoryCutoff?: () => Date;
	allowPrivateLlmUrls?: boolean;
	/** Engines a connection may use. Defaults to the engines that have a driver adapter. */
	supportedEngines?: ConnectionCommandDeps["supportedEngines"];
	/** Builds the driver of a target database. Defaults to the adapter of its engine. */
	createDriver?: DriverFactory;
}

/** Public routes first; every other `/api/*` route requires a session. */
export function createApp({
	auth,
	db,
	secretBox,
	isSignUpOpen,
	executionHistoryCutoff = executionLogCutoff,
	allowPrivateLlmUrls = false,
	supportedEngines = availableEngines,
	createDriver = createEngineDriver,
}: AppDeps) {
	const repository = createDrizzleConnectionRepository(db, secretBox);
	const views = createDrizzleConnectionViews(db);
	// Stored passwords are unsealed by the use cases that open a driver, nowhere else.
	const driverDeps = {
		connections: repository,
		openSecret: secretBox.open,
		createDriver,
	};
	const { insert, readSqlHistory } = createDrizzleExecutionLog(db);
	const recorder = { insert, createId: randomUUID, seal: secretBox.seal };
	const drivers = createConnectionDrivers(
		driverDeps,
		(driver, scope) =>
			auditedDriver(driver, scope, (entry) => recordExecution(recorder, entry)),
		(userId, connectionId) => {
			structure.evict({ userId, connectionId });
		},
	);
	const structure = createStructureCache(drivers.open);
	const compatibleEndpoint = createCompatibleEndpoint(allowPrivateLlmUrls);
	const llmSettings = createDrizzleLlmSettings(db);
	const toolConnections = createToolConnections(views, structure, drivers.open);
	const grants = createDrizzleGrants(db);
	const app = new Hono();
	app.use("*", async (c, next) => {
		await next();
		c.header("X-Frame-Options", "DENY");
		c.header("Content-Security-Policy", "frame-ancestors 'none'", {
			append: true,
		});
	});
	if (typeof auth.options.baseURL === "string" && auth.options.baseURL) {
		const authServerMetadata = oauthProviderAuthServerMetadata(auth);
		const resource = new URL("/mcp", auth.options.baseURL);
		const mcp = protectMcp(
			auth,
			resource,
			(userId, clientId) => {
				const scope = { userId, clientId };
				const connectionIds = grants.resolveGrant(scope);
				if (connectionIds) grants.recordUse(scope, new Date());
				return connectionIds;
			},
			createMcpServerHandler(toolConnections, resource),
		);
		app
			.post("/mcp", (c) => mcp(c.req.raw))
			// No session stream or session end: tell legacy clients per the transport spec.
			.all("/mcp", (c) => c.body(null, 405, { Allow: "POST" }))
			.get("/.well-known/oauth-protected-resource", (c) =>
				auth.handler(c.req.raw),
			)
			.get("/.well-known/oauth-protected-resource/mcp", (c) =>
				auth.handler(c.req.raw),
			)
			.get("/.well-known/oauth-authorization-server", (c) =>
				authServerMetadata(c.req.raw),
			);
	}
	const modelFor = (userId: string) => {
		const llm = requireLlm(llmSettings, userId);
		return llm.ok
			? () =>
					createConfiguredLanguageModel(
						secretBox,
						compatibleEndpoint.fetch,
						llm.settings,
					)
			: undefined;
	};
	return (
		app
			.get("/api/health", (c) => c.json({ status: "ok" }))
			.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))
			// Lets the sign-in page hide the sign-up link once sign-up is closed.
			.get("/api/sign-up", async (c) => c.json({ open: await isSignUpOpen() }))
			.use("/api/*", requireSession(auth))
			.route(
				"/api/mcp",
				mcpClientRoutes(auth, {
					grants,
					connections: views,
					async completeConsent(scope, connectionIds, oauthQuery, request) {
						if (!oauthClientExists(db, scope.clientId))
							return { ok: false, error: "client-not-found" };
						const approved = await approveMcpConsent(
							auth,
							scope,
							oauthQuery,
							request,
						);
						if (!approved) return { ok: false, error: "consent-failed" };
						return db.transaction(
							(tx) => {
								const error = approved.persist(tx);
								if (error) return { ok: false, error } as const;
								createDrizzleGrants(tx).replaceConnections(
									scope,
									connectionIds,
									new Date(),
								);
								return { ok: true, url: approved.url } as const;
							},
							{ behavior: "immediate" },
						);
					},
				}),
			)
			.route(
				"/api/executions",
				executionRoutes({
					readSqlHistory,
					open: secretBox.open,
					cutoff: executionHistoryCutoff,
				}),
			)
			.route(
				"/api/llm-settings",
				llmSettingsRoutes({
					repository: llmSettings,
					seal: secretBox.seal,
					validateCompatibleUrl: compatibleEndpoint.validate,
					testProvider: (settings) =>
						testProvider(secretBox, compatibleEndpoint.fetch, settings),
				}),
			)
			.route("/api/engines", engineRoutes({ supportedEngines }))
			.route(
				"/api/connections",
				connectionRoutes({
					...driverDeps,
					probeDriver,
					repository,
					views,
					supportedEngines,
					createId: randomUUID,
					drivers,
				}),
			)
			.route(
				"/api/connections",
				structureRoutes({
					...structure,
					ownsConnection: async ({ userId, connectionId }) =>
						(await views.get(userId, connectionId)) !== undefined,
				}),
			)
			.route("/api/connections", rowsRoutes(structure))
			.route("/api/connections", diagramRoutes(structure))
			.route(
				"/api/connections",
				chartRoutes({
					findConnection: views.get,
					openDriver: drivers.open,
					getStructureWithDriver: structure.getStructureWithDriver,
					selectTable,
					getProposer: (userId) => {
						const model = modelFor(userId);
						return model && ((input) => proposeChartsWithAiSdk(model(), input));
					},
				}),
			)
			.route(
				"/api/connections",
				sqlAssistantRoutes({
					getStructure: structure.getStructure,
					findConnectionEngine: async ({ userId, connectionId }) =>
						(await views.get(userId, connectionId))?.engine,
					getGenerator: (userId) => {
						const model = modelFor(userId);
						return model && ((input) => generateSqlWithAiSdk(model(), input));
					},
				}),
			)
			.route(
				"/api/connections",
				chatRoutes({
					findConnection: views.get,
					connections: toolConnections,
					conversations: createDrizzleConversationRepository(db, secretBox),
					createId: randomUUID,
					getAnswer: (userId) => {
						const model = modelFor(userId);
						return model && ((input) => streamChatWithAiSdk(model(), input));
					},
				}),
			)
			.route(
				"/api/connections",
				queryRoutes(drivers.open, structure, () => performance.now()),
			)
	);
}

/** The API's routes, for the typed client (`hc<AppType>`). */
export type AppType = ReturnType<typeof createApp>;
