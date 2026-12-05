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

it("lets an OAuth client query only the data its user can share", async () => {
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

	const resource = new URL("/mcp", origin);
	const unauthenticated = await fetch(resource, { method: "POST" });
	expect(unauthenticated.status).toBe(401);
	const challenge = unauthenticated.headers.get("www-authenticate");
	const advertisedMetadata = challenge?.match(
		/resource_metadata="([^"]+)"/,
	)?.[1];
	assert(advertisedMetadata);
	expect(advertisedMetadata).toBe(
		`${origin}/.well-known/oauth-protected-resource/mcp`,
	);
	const {
		authorizationServerUrl,
		authorizationServerMetadata: metadata,
		resourceMetadata,
	} = await discoverOAuthServerInfo(resource, {
		resourceMetadataUrl: new URL(advertisedMetadata),
	});
	expect(resourceMetadata).toMatchObject({
		resource: resource.href,
		authorization_servers: [origin],
	});
	assert(metadata?.registration_endpoint);

	const redirectUri = new URL("/callback", origin);
	const clientInformation = await registerClient(authorizationServerUrl, {
		metadata,
		clientMetadata: {
			client_name: "DBVision MCP test",
			redirect_uris: [redirectUri.href],
			token_endpoint_auth_method: "none",
			grant_types: ["authorization_code"],
		},
	});
	expect(clientInformation.token_endpoint_auth_method).toBe("none");

	function post(path: string, body: unknown, cookie = "") {
		return fetch(new URL(path, origin), {
			method: "POST",
			headers: { "content-type": "application/json", origin, cookie },
			body: JSON.stringify(body),
		});
	}

	async function signUpUser(name: string) {
		const response = await post("/api/auth/sign-up/email", credentials(name));
		expect(response.status).toBe(200);
		const { user } = (await response.json()) as { user: { id: string } };
		return { id: user.id, cookie: cookieFrom(response) };
	}

	async function connectClient(cookie: string) {
		const state = randomUUID();
		const { authorizationUrl, codeVerifier } = await startAuthorization(
			authorizationServerUrl,
			{
				metadata,
				clientInformation,
				redirectUrl: redirectUri,
				resource,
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
		const consentPage = new URL(navigation.url, origin);
		expect(`${consentPage.origin}${consentPage.pathname}`).toBe(
			`${origin}/consent`,
		);
		const consent = await post(
			"/api/auth/oauth2/consent",
			{
				accept: true,
				oauth_query: consentPage.search.slice(1),
			},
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
			resource,
			iss: callback.searchParams.get("iss") ?? undefined,
		});
		const client = new Client({ name: "dbvision-test", version: "1.0.0" });
		onTestFinished(() => client.close());
		await client.connect(
			new StreamableHTTPClientTransport(resource, {
				authProvider: { token: async () => tokens.access_token },
			}),
		);
		return client;
	}

	const owner = await signUpUser("owner");
	const connection = await post(
		"/api/connections",
		{
			name: "Shop",
			engine: "sqlite",
			file,
			aiDataMode: "schema",
		},
		owner.cookie,
	);
	expect(connection.status).toBe(201);
	const { id: connectionId } = (await connection.json()) as { id: string };
	const ownerClient = await connectClient(owner.cookie);
	const { tools } = await ownerClient.listTools();
	expect(tools.map(({ name }) => name).sort()).toEqual([
		"describe_table",
		"list_connections",
		"list_tables",
		"run_query",
		"sample_rows",
	]);
	const query = {
		name: "run_query",
		arguments: { connectionId, sql: "SELECT id FROM orders" },
	};
	const result = await ownerClient.callTool(query);
	expect(result.isError).toBeFalsy();
	const [content] = result.content;
	assert(content?.type === "text");
	expect(JSON.parse(content.text)).toEqual({
		columns: [{ name: "id", type: "INTEGER", kind: "number" }],
		rowCount: 1,
		truncated: false,
	});
	const audit = [
		{
			connectionId,
			userId: owner.id,
			origin: "mcp",
			mcpClientId: clientInformation.client_id,
			operation: "execute",
			statement: null,
		},
	];
	expect(readExecutions(dataDir)).toMatchObject(audit);

	const otherUser = await signUpUser("other");
	const otherClient = await connectClient(otherUser.cookie);
	const denied = await otherClient.callTool(query);
	expect(denied.isError).toBe(true);
	const [error] = denied.content;
	assert(error?.type === "text");
	expect(JSON.parse(error.text)).toEqual({
		code: "connection-not-found",
		message: "Connection not found",
	});
	expect(readExecutions(dataDir)).toMatchObject(audit);
});
