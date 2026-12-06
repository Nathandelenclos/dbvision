import { expect, it } from "vitest";
import { suggestCharts } from "./charts/application/use-cases/suggest-charts.ts";
import { answerChat } from "./chat/application/commands/answer-chat.ts";
import { deleteConversation } from "./chat/application/commands/delete-conversation.ts";
import {
	getConversation,
	listConversations,
} from "./chat/application/queries/conversations.ts";
import { createConnection } from "./connections/application/commands/create-connection.ts";
import { deleteConnection } from "./connections/application/commands/delete-connection.ts";
import { updateConnection } from "./connections/application/commands/update-connection.ts";
import {
	testConnection,
	testSavedConnection,
} from "./connections/application/queries/test-connection.ts";
import {
	demoFeatures,
	type RestrictedFeature,
	UnavailableInDemoError,
} from "./demo/application/index.ts";
import {
	deleteLlmSettings,
	saveLlmSettings,
} from "./llm/application/commands/settings.ts";
import {
	getLlmSettings,
	testLlmSettings,
} from "./llm/application/queries/settings.ts";
import {
	grantAccess,
	revokeClient,
} from "./mcp/application/commands/client-access.ts";
import { listClients } from "./mcp/application/queries/list-clients.ts";
import { listSqlHistory } from "./query-log/application/queries/list-sql-history.ts";
import { generateSql } from "./sql-assistant/application/queries/generate-sql.ts";
import { refreshStructure } from "./structure/application/commands/refresh-structure.ts";

const scope = { userId: "visitor", connectionId: "shop" };
const conversation = { ...scope, conversationId: "conversation" };
const client = { userId: "visitor", clientId: "client" };
const shop = {
	engine: "postgres",
	host: "10.0.0.5",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "disable",
} as const;

/**
 * Every use case a demo turns off, with the feature it asks for. Each runs on dependencies
 * that record any use: a repository, a driver factory, the secret box, a provider.
 */
// biome-ignore lint/suspicious/noExplicitAny: each use case has its own dependencies, replaced here by one recording stand-in.
type Run = (deps: any) => unknown;
const restricted: [string, RestrictedFeature, Run][] = [
	[
		"creating a connection",
		"connection-changes",
		(deps) => createConnection(deps, { ...shop, userId: "visitor", name: "x" }),
	],
	[
		"updating a connection",
		"connection-changes",
		(deps) =>
			updateConnection(deps, { userId: "visitor", id: "shop", name: "x" }),
	],
	[
		"deleting a connection",
		"connection-changes",
		(deps) => deleteConnection(deps, { userId: "visitor", id: "shop" }),
	],
	[
		"testing unsaved connection settings",
		"connection-tests",
		(deps) => testConnection(deps, shop),
	],
	[
		"testing a saved connection with other settings",
		"connection-tests",
		(deps) =>
			testSavedConnection(deps, {
				userId: "visitor",
				id: "shop",
				host: "10.0.0.5",
			}),
	],
	[
		"refreshing the structure",
		"structure-refresh",
		(deps) => refreshStructure(deps, scope),
	],
	[
		"saving AI settings",
		"ai",
		(deps) =>
			saveLlmSettings(deps, {
				userId: "visitor",
				provider: "openai",
				model: "model",
				baseUrl: null,
				apiKey: "not-a-real-key",
			}),
	],
	["deleting AI settings", "ai", (deps) => deleteLlmSettings(deps, "visitor")],
	["reading AI settings", "ai", (deps) => getLlmSettings(deps, "visitor")],
	["testing the AI provider", "ai", (deps) => testLlmSettings(deps, "visitor")],
	[
		"chatting",
		"ai",
		(deps) =>
			answerChat(deps, {
				...scope,
				message: "hello",
				signal: new AbortController().signal,
			}),
	],
	["listing conversations", "ai", (deps) => listConversations(deps, scope)],
	[
		"reading a conversation",
		"ai",
		(deps) => getConversation(deps, conversation),
	],
	[
		"deleting a conversation",
		"ai",
		(deps) => deleteConversation(deps, conversation),
	],
	[
		"generating SQL",
		"ai",
		(deps) => generateSql(deps, { ...scope, request: "all orders" }),
	],
	[
		"suggesting charts",
		"ai",
		(deps) =>
			suggestCharts(deps, {
				...scope,
				source: { type: "table", schema: "public", name: "orders" },
			}),
	],
	[
		"granting an MCP client access",
		"mcp",
		(deps) => grantAccess(deps, { ...client, connectionIds: ["shop"] }),
	],
	["revoking an MCP client", "mcp", (deps) => revokeClient(deps, client)],
	["listing MCP clients", "mcp", (deps) => listClients(deps, "visitor")],
	[
		"reading the SQL history",
		"sql-history",
		(deps) => listSqlHistory(deps, { ...scope, limit: 10 }),
	],
];

it.each(restricted)(
	"refuses %s on a demo before it uses any dependency",
	async (_useCase, feature, run) => {
		const used: PropertyKey[] = [];
		const deps = new Proxy(
			{ requireFeature: demoFeatures },
			{
				get(target, key, receiver) {
					if (key !== "requireFeature") used.push(key);
					return Reflect.get(target, key, receiver);
				},
			},
		);

		const refusal = await Promise.resolve()
			.then(() => run(deps))
			.catch((error: unknown) => error);

		expect(refusal).toBeInstanceOf(UnavailableInDemoError);
		expect(refusal).toMatchObject({ feature });
		expect(used).toEqual([]);
	},
);
