import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import {
	Client,
	discoverOAuthServerInfo,
	exchangeAuthorization,
	registerClient,
	StreamableHTTPClientTransport,
	startAuthorization,
} from "@modelcontextprotocol/client";
import Database from "better-sqlite3";
import { assert, expect, it, onTestFinished, vi } from "vitest";
import {
	cookieFrom,
	credentials,
	newDataDir,
	readExecutions,
	startApp,
} from "./testing/app.ts";

/** DBVision on a real loopback port, with a shop database to query. */
async function startServer() {
	const dataDir = newDataDir();
	const sqliteDir = newDataDir();
	const file = "shop.sqlite";
	const database = new Database(join(sqliteDir, file));
	try {
		database.exec(`
			CREATE TABLE orders (id INTEGER PRIMARY KEY);
			INSERT INTO orders VALUES (42);
		`);
	} finally {
		database.close();
	}

	const listener = createAdaptorServer({
		fetch: (request) => app.fetch(request),
	});
	onTestFinished(async () => {
		await listener[Symbol.asyncDispose]();
	});
	listener.listen(0, "127.0.0.1");
	await once(listener, "listening");
	const address = listener.address();
	assert(address && typeof address !== "string");
	const origin = `http://127.0.0.1:${address.port}`;
	vi.stubEnv("BETTER_AUTH_URL", origin);
	vi.stubEnv("DBVISION_DATA_DIR", dataDir);
	vi.stubEnv("DBVISION_SQLITE_DIR", sqliteDir);
	onTestFinished(() => {
		vi.unstubAllEnvs();
	});
	const app = startApp({
		dataDir,
		publicUrl: process.env.BETTER_AUTH_URL,
		allowSignUp: true,
	});
	return { dataDir, file, origin, resource: new URL("/mcp", origin) };
}

type Server = Awaited<ReturnType<typeof startServer>>;

function post(server: Server, path: string, body: unknown, cookie = "") {
	return fetch(new URL(path, server.origin), {
		method: "POST",
		headers: {
			"content-type": "application/json",
			origin: server.origin,
			cookie,
		},
		body: JSON.stringify(body),
	});
}

async function signUpUser(server: Server, name: string) {
	const response = await post(
		server,
		"/api/auth/sign-up/email",
		credentials(name),
	);
	expect(response.status).toBe(200);
	const { user } = (await response.json()) as { user: { id: string } };
	return { id: user.id, cookie: cookieFrom(response) };
}

async function createShopConnection(server: Server, cookie: string) {
	const response = await post(
		server,
		"/api/connections",
		{
			name: "Shop",
			engine: "sqlite",
			file: server.file,
			aiDataMode: "schema",
		},
		cookie,
	);
	expect(response.status).toBe(201);
	const { id } = (await response.json()) as { id: string };
	return id;
}

/** Follows the `WWW-Authenticate` challenge of an unauthenticated `POST /mcp`. */
async function discover(server: Server) {
	const challenge = await fetch(server.resource, { method: "POST" });
	const advertisedMetadata = challenge.headers
		.get("www-authenticate")
		?.match(/resource_metadata="([^"]+)"/)?.[1];
	assert(advertisedMetadata);
	const info = await discoverOAuthServerInfo(server.resource, {
		resourceMetadataUrl: new URL(advertisedMetadata),
	});
	assert(info.authorizationServerMetadata?.registration_endpoint);
	return { challenge, advertisedMetadata, ...info };
}

/** Dynamic client registration as a public client, with no secret. */
async function registerPublicClient(
	server: Server,
	discovery: Awaited<ReturnType<typeof discover>>,
) {
	const redirectUri = new URL("/callback", server.origin);
	const clientInformation = await registerClient(
		discovery.authorizationServerUrl,
		{
			metadata: discovery.authorizationServerMetadata,
			clientMetadata: {
				client_name: "DBVision MCP test",
				redirect_uris: [redirectUri.href],
				token_endpoint_auth_method: "none",
				grant_types: ["authorization_code"],
			},
		},
	);
	expect(clientInformation.token_endpoint_auth_method).toBe("none");
	return { clientInformation, redirectUri };
}

/** The whole flow: PKCE S256, the signed-in user's consent, the code exchange, then an MCP session. */
async function connectClient(
	server: Server,
	cookie: string,
	connectionId: string,
) {
	const discovery = await discover(server);
	const { clientInformation, redirectUri } = await registerPublicClient(
		server,
		discovery,
	);
	const { authorizationServerUrl, authorizationServerMetadata: metadata } =
		discovery;
	const state = randomUUID();
	const { authorizationUrl, codeVerifier } = await startAuthorization(
		authorizationServerUrl,
		{
			metadata,
			clientInformation,
			redirectUrl: redirectUri,
			resource: server.resource,
			state,
		},
	);
	expect(authorizationUrl.searchParams.get("code_challenge_method")).toBe(
		"S256",
	);
	const authorization = await fetch(authorizationUrl, {
		headers: { accept: "application/json", cookie },
		redirect: "manual",
	});
	expect(authorization.status).toBe(200);
	const navigation = await authorization.json();
	expect(navigation).toMatchObject({
		redirect: true,
		url: expect.any(String),
	});
	const consentPage = new URL(navigation.url, server.origin);
	expect(`${consentPage.origin}${consentPage.pathname}`).toBe(
		`${server.origin}/consent`,
	);
	const consent = await post(
		server,
		"/api/mcp/access",
		{ oauthQuery: consentPage.search.slice(1), connectionIds: [connectionId] },
		cookie,
	);
	expect(consent.status).toBe(200);
	const callback = new URL((await consent.json()).url);
	expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri.href);
	expect(callback.searchParams.get("state")).toBe(state);
	const authorizationCode = callback.searchParams.get("code");
	assert(authorizationCode);
	const tokens = await exchangeAuthorization(authorizationServerUrl, {
		metadata,
		clientInformation,
		authorizationCode,
		codeVerifier,
		redirectUri,
		resource: server.resource,
		iss: callback.searchParams.get("iss") ?? undefined,
	});
	const client = new Client({ name: "dbvision-test", version: "1.0.0" });
	onTestFinished(() => client.close());
	await client.connect(
		new StreamableHTTPClientTransport(server.resource, {
			authProvider: { token: async () => tokens.access_token },
		}),
	);
	return { client, clientId: clientInformation.client_id };
}

function runQuery(connectionId: string) {
	return {
		name: "run_query",
		arguments: { connectionId, sql: "SELECT id FROM orders" },
	};
}

it("challenges a client without a token and tells it where to authorize", async () => {
	const server = await startServer();

	const { challenge, advertisedMetadata, resourceMetadata } =
		await discover(server);

	expect(challenge.status).toBe(401);
	expect(advertisedMetadata).toBe(
		`${server.origin}/.well-known/oauth-protected-resource/mcp`,
	);
	expect(resourceMetadata).toMatchObject({
		resource: server.resource.href,
		authorization_servers: [server.origin],
	});
});

it("lets an authorized client list the tools and query its user's connection, with an mcp audit row", async () => {
	const server = await startServer();
	const owner = await signUpUser(server, "owner");
	const connectionId = await createShopConnection(server, owner.cookie);

	const { client, clientId } = await connectClient(
		server,
		owner.cookie,
		connectionId,
	);
	const { tools } = await client.listTools();
	const result = await client.callTool(runQuery(connectionId));

	expect(tools.map(({ name }) => name).sort()).toEqual([
		"describe_table",
		"list_connections",
		"list_tables",
		"run_query",
		"sample_rows",
	]);
	expect(result.isError).toBeFalsy();
	const [content] = result.content;
	assert(content?.type === "text");
	expect(JSON.parse(content.text)).toEqual({
		columns: [{ name: "id", type: "INTEGER", kind: "number" }],
		rowCount: 1,
		truncated: false,
	});
	expect(readExecutions(server.dataDir)).toMatchObject([
		{
			connectionId,
			userId: owner.id,
			origin: "mcp",
			mcpClientId: clientId,
			operation: "execute",
			statement: null,
		},
	]);
});

it("hides a user's connection from another user's token and runs nothing", async () => {
	const server = await startServer();
	const owner = await signUpUser(server, "owner");
	const connectionId = await createShopConnection(server, owner.cookie);
	const otherUser = await signUpUser(server, "other");

	const otherConnection = await createShopConnection(server, otherUser.cookie);
	const { client } = await connectClient(
		server,
		otherUser.cookie,
		otherConnection,
	);
	const denied = await client.callTool(runQuery(connectionId));

	expect(denied.isError).toBe(true);
	const [error] = denied.content;
	assert(error?.type === "text");
	expect(JSON.parse(error.text)).toEqual({
		code: "connection-not-found",
		message: "Connection not found",
	});
	expect(readExecutions(server.dataDir)).toEqual([]);
});
