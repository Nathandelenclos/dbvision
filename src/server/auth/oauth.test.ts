import { createHash, randomBytes, randomUUID } from "node:crypto";
import { assert, describe, expect, it, onTestFinished, vi } from "vitest";
import { openDatabase } from "../db/index.ts";
import { jwks } from "../db/schema.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	newSecret,
	post,
	signIn,
	signUp,
	startApp,
	withTestDatabase,
} from "../testing/app.ts";
import { createAuthForStartup } from "./auth.ts";

const publicUrl = "http://localhost";
const resource = `${publicUrl}/mcp`;
const redirectUri = "http://127.0.0.1:8080/callback";
const oauth = "/api/auth/oauth2";
const registration = {
	client_name: "MCP client",
	redirect_uris: [redirectUri],
	token_endpoint_auth_method: "none",
	grant_types: ["authorization_code", "refresh_token"],
};

async function registerClient(app: App, callback = redirectUri) {
	const response = await post(app, `${oauth}/register`, {
		...registration,
		redirect_uris: [callback],
	});
	expect(response.status).toBe(201);
	const client = await response.json();
	expect(client.token_endpoint_auth_method).toBe("none");
	expect(client).not.toHaveProperty("client_secret");
	return client.client_id as string;
}

function authorize(
	app: App,
	clientId: string,
	verifier: string,
	cookie?: string,
) {
	const query = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: "offline_access",
		resource,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	});
	return app.request(`${oauth}/authorize?${query}`, {
		headers: cookie ? { cookie } : {},
	});
}

async function exchangeToken(app: App, input: Record<string, string>) {
	const response = await app.request(`${oauth}/token`, {
		method: "POST",
		body: new URLSearchParams(input),
	});
	expect(response.status).toBe(200);
	const tokens = (await response.json()) as {
		access_token: string;
		refresh_token: string;
		expires_in: number;
	};
	const claims = tokens.access_token.split(".")[1];
	assert(claims);
	expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject(
		{
			iss: publicUrl,
			aud: resource,
		},
	);
	expect(tokens.expires_in).toBe(3600);
	expect(tokens.refresh_token).toBeTruthy();
	return tokens;
}

async function connectionId(app: App, cookie: string) {
	const response = await post(
		app,
		"/api/connections",
		{
			name: randomUUID(),
			engine: "postgres",
			host: "shop.internal",
			port: 5432,
			database: "shop",
			user: "reader",
		},
		cookie,
	);
	expect(response.status).toBe(201);
	return (await response.json()).id as string;
}

async function grantCode(
	app: App,
	clientId: string,
	verifier: string,
	cookie: string,
	state?: string,
) {
	const query = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: "offline_access",
		resource,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
		...(state ? { state } : {}),
	});
	const authorization = await app.request(`${oauth}/authorize?${query}`, {
		headers: { cookie },
	});
	const location = authorization.headers.get("location");
	assert(location);
	const consent = await post(
		app,
		"/api/mcp/access",
		{
			oauthQuery: new URL(location, publicUrl).search.slice(1),
			connectionIds: [await connectionId(app, cookie)],
		},
		cookie,
	);
	const callback = new URL((await consent.json()).url);
	const code = callback.searchParams.get("code");
	assert(code);
	return { code, state: callback.searchParams.get("state") };
}

function token(app: App, input: Record<string, string>) {
	return app.request(`${oauth}/token`, {
		method: "POST",
		body: new URLSearchParams(input),
	});
}

async function issueTokens(app: App, clientId: string, cookie: string) {
	const verifier = randomBytes(32).toString("base64url");
	const { code } = await grantCode(app, clientId, verifier, cookie);
	return exchangeToken(app, {
		grant_type: "authorization_code",
		client_id: clientId,
		redirect_uri: redirectUri,
		code_verifier: verifier,
		code,
		resource,
	});
}

function keyId(jwt: string) {
	return JSON.parse(
		Buffer.from(jwt.split(".")[0] ?? "", "base64url").toString(),
	).kid as string;
}

function startAuth(dataDir: string, secret: string, mcpEnabled = true) {
	const db = openDatabase(dataDir);
	onTestFinished(() => {
		db.$client.close();
	});
	return createAuthForStartup(
		db,
		{
			secret,
			publicUrl: mcpEnabled ? publicUrl : undefined,
			allowSignUp: false,
			hasMcpGrant: () => false,
		},
		console.warn,
	);
}

function storedKeyIds(dataDir: string) {
	return withTestDatabase(dataDir, (db) =>
		db
			.select()
			.from(jwks)
			.all()
			.map(({ id }) => id),
	);
}

function watchStartupWarnings() {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	onTestFinished(() => warn.mockRestore());
	return warn;
}

describe("OAuth for MCP clients", () => {
	it("starts with no signing keys and leaves key creation to Better Auth", async () => {
		const dataDir = newDataDir();
		const warn = watchStartupWarnings();

		await startAuth(dataDir, newSecret());

		expect(storedKeyIds(dataDir)).toEqual([]);
		expect(warn).not.toHaveBeenCalled();
	});

	it("starts after an auth secret change and issues a token with a fresh key", async () => {
		const dataDir = newDataDir();
		const oldSecret = newSecret();
		const secret = newSecret();
		const app = startApp({ dataDir, publicUrl, secret: oldSecret });
		const user = credentials("ada");
		const clientId = await registerClient(app);
		const first = await issueTokens(
			app,
			clientId,
			cookieFrom(await signUp(app, user)),
		);
		const warn = watchStartupWarnings();

		await startAuth(dataDir, secret);

		expect(storedKeyIds(dataDir)).toEqual([]);
		expect(warn.mock.calls).toEqual([
			[
				JSON.stringify({
					message:
						"Removed signing keys that the current auth secret could not decrypt. Affected MCP clients must refresh their tokens or sign in again.",
					removedKeys: 1,
				}),
			],
		]);
		const restarted = startApp({ dataDir, publicUrl, secret });
		const second = await exchangeToken(restarted, {
			grant_type: "refresh_token",
			client_id: clientId,
			refresh_token: first.refresh_token,
			resource,
		});
		expect(keyId(second.access_token)).not.toBe(keyId(first.access_token));
		expect(storedKeyIds(dataDir)).toEqual([keyId(second.access_token)]);
	});

	it("keeps the existing key when the auth secret has not changed", async () => {
		const dataDir = newDataDir();
		const secret = newSecret();
		const app = startApp({ dataDir, publicUrl, secret });
		const before = await app.request("/api/auth/jwks");
		const keys = await before.json();
		const warn = watchStartupWarnings();

		const auth = await startAuth(dataDir, secret);

		expect(before.status).toBe(200);
		expect(keys.keys).toHaveLength(1);
		expect(await auth.api.getJwks()).toEqual(keys);
		expect(warn).not.toHaveBeenCalled();
	});

	it("keeps a versioned key until Better Auth retires its encryption secret", async () => {
		const dataDir = newDataDir();
		const secret = newSecret();
		const previous = newSecret();
		vi.stubEnv("BETTER_AUTH_SECRETS", `1:${previous}`);
		onTestFinished(() => {
			vi.unstubAllEnvs();
		});
		const app = startApp({ dataDir, publicUrl, secret });
		expect((await app.request("/api/auth/jwks")).status).toBe(200);
		const ids = storedKeyIds(dataDir);
		expect(ids).toHaveLength(1);
		const warn = watchStartupWarnings();

		const current = `2:${newSecret()}`;
		vi.stubEnv("BETTER_AUTH_SECRETS", `${current},1:${previous}`);
		await startAuth(dataDir, secret);
		expect(storedKeyIds(dataDir)).toEqual(ids);
		expect(warn).not.toHaveBeenCalled();

		vi.stubEnv("BETTER_AUTH_SECRETS", current);
		await startAuth(dataDir, secret);
		expect(storedKeyIds(dataDir)).toEqual([]);
		expect(warn).toHaveBeenCalledTimes(1);
	});

	it("removes only signing keys that the current auth secret cannot decrypt", async () => {
		const dataDir = newDataDir();
		const secret = newSecret();
		const app = startApp({ dataDir, publicUrl, secret });
		expect((await app.request("/api/auth/jwks")).status).toBe(200);
		const keptIds = storedKeyIds(dataDir);
		expect(keptIds).toHaveLength(1);
		const otherDataDir = newDataDir();
		const otherApp = startApp({ dataDir: otherDataDir, publicUrl });
		expect((await otherApp.request("/api/auth/jwks")).status).toBe(200);
		const oldKeys = withTestDatabase(otherDataDir, (db) =>
			db.select().from(jwks).all(),
		);
		withTestDatabase(dataDir, (db) => db.insert(jwks).values(oldKeys).run());
		const warn = watchStartupWarnings();

		await startAuth(dataDir, secret);

		expect(storedKeyIds(dataDir)).toEqual(keptIds);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({
			removedKeys: 1,
		});
	});

	it("leaves stored signing keys alone when OAuth for MCP is disabled", async () => {
		const dataDir = newDataDir();
		const app = startApp({ dataDir, publicUrl });
		expect((await app.request("/api/auth/jwks")).status).toBe(200);
		const ids = storedKeyIds(dataDir);
		withTestDatabase(dataDir, (db) =>
			db.update(jwks).set({ privateKey: "not a key" }).run(),
		);
		const warn = watchStartupWarnings();

		await startAuth(dataDir, newSecret(), false);

		expect(storedKeyIds(dataDir)).toEqual(ids);
		expect(warn).not.toHaveBeenCalled();
	});

	it("fails startup when the signing keys cannot be read from the database", async () => {
		const dataDir = newDataDir();
		withTestDatabase(dataDir, (db) => db.$client.exec("DROP TABLE jwks"));
		const warn = watchStartupWarnings();

		await expect(startAuth(dataDir, newSecret())).rejects.toThrow(
			"no such table: jwks",
		);

		expect(warn).not.toHaveBeenCalled();
	});

	it("keeps all stored keys when unexpected key data prevents the startup check", async () => {
		const dataDir = newDataDir();
		const oldApp = startApp({ dataDir, publicUrl });
		expect((await oldApp.request("/api/auth/jwks")).status).toBe(200);
		const invalidId = randomUUID();
		withTestDatabase(dataDir, (db) =>
			db
				.insert(jwks)
				.values({
					id: invalidId,
					privateKey: newSecret(),
					publicKey: "{}",
					createdAt: new Date(),
				})
				.run(),
		);
		const ids = storedKeyIds(dataDir);
		const warn = watchStartupWarnings();

		await expect(startAuth(dataDir, newSecret())).rejects.toThrow(
			"Invalid stored signing key format.",
		);

		expect(storedKeyIds(dataDir)).toEqual(ids);
		expect(warn).not.toHaveBeenCalled();
	});

	it("publishes resource and authorization server discovery for the public origin", async () => {
		const origin = "https://dbvision.example";
		const app = startApp({ publicUrl: origin });
		for (const suffix of ["", "/mcp"]) {
			const metadata = await app.request(
				`/.well-known/oauth-protected-resource${suffix}`,
			);
			expect(metadata.status).toBe(200);
			expect(await metadata.json()).toMatchObject({
				resource: `${origin}/mcp`,
				authorization_servers: [origin],
			});
		}
		const response = await app.request(
			"/.well-known/oauth-authorization-server",
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			issuer: origin,
			authorization_endpoint: `${origin}${oauth}/authorize`,
			token_endpoint: `${origin}${oauth}/token`,
			registration_endpoint: `${origin}${oauth}/register`,
			client_id_metadata_document_supported: true,
			code_challenge_methods_supported: ["S256"],
			scopes_supported: ["openid", "profile", "email", "offline_access"],
		});
	});

	it("redirects an unauthenticated authorization request to login", async () => {
		const app = startApp({ publicUrl });
		const clientId = await registerClient(app);
		const response = await authorize(
			app,
			clientId,
			randomBytes(32).toString("base64url"),
		);

		expect(response.status).toBe(302);
		const location = response.headers.get("location");
		assert(location);
		expect(new URL(location, publicUrl).pathname).toBe("/login");
	});

	it("requires an S256 challenge for a public client with an HTTPS callback", async () => {
		const app = startApp({ publicUrl });
		const callback = "https://client.example/callback";
		const clientId = await registerClient(app, callback);
		const query = new URLSearchParams({
			client_id: clientId,
			redirect_uri: callback,
			response_type: "code",
			resource,
		});
		const response = await app.request(`${oauth}/authorize?${query}`);

		expect(response.status).toBe(302);
		const location = response.headers.get("location");
		assert(location);
		expect(new URL(location).searchParams.get("error")).toBe("invalid_request");
	});

	it("exchanges a consented PKCE code for a resource token and refreshes it", async () => {
		const app = startApp({ publicUrl });
		const clientId = await registerClient(app);
		const signedIn = await signUp(app, credentials("ada"));
		expect(signedIn.status).toBe(200);
		const cookie = cookieFrom(signedIn);
		const verifier = randomBytes(32).toString("base64url");
		const authorization = await authorize(app, clientId, verifier, cookie);

		expect(authorization.status).toBe(302);
		const location = authorization.headers.get("location");
		assert(location);
		const consentUrl = new URL(location, publicUrl);
		expect(consentUrl.pathname).toBe("/consent");
		const consent = await post(
			app,
			"/api/mcp/access",
			{
				oauthQuery: consentUrl.search.slice(1),
				connectionIds: [await connectionId(app, cookie)],
			},
			cookie,
		);
		expect(consent.status).toBe(200);
		const callback = new URL((await consent.json()).url);
		expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri);
		const code = callback.searchParams.get("code");
		assert(code);

		const tokens = await exchangeToken(app, {
			grant_type: "authorization_code",
			client_id: clientId,
			redirect_uri: redirectUri,
			code_verifier: verifier,
			code,
			resource,
		});
		const refreshed = await exchangeToken(app, {
			grant_type: "refresh_token",
			client_id: clientId,
			refresh_token: tokens.refresh_token,
		});
		expect(refreshed.access_token).not.toBe(tokens.access_token);
		expect(refreshed.refresh_token).not.toBe(tokens.refresh_token);
	});

	it.each([
		[
			"a confidential client",
			{ token_endpoint_auth_method: "client_secret_basic" },
			"invalid_client_metadata",
		],
		[
			"a non-loopback HTTP redirect",
			{ redirect_uris: ["http://client.example/callback"] },
			"invalid_redirect_uri",
		],
		[
			"a native redirect scheme",
			{ redirect_uris: ["app.example:/callback"] },
			"invalid_redirect_uri",
		],
		[
			"a back-channel logout callback",
			{ backchannel_logout_uri: "https://client.example/logout" },
			"invalid_client_metadata",
		],
	])("rejects DCR for %s", async (_label, metadata, error) => {
		const app = startApp({ publicUrl });
		const response = await post(app, `${oauth}/register`, {
			...registration,
			...metadata,
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error });
	});

	it("passes state back and accepts an authorization code only once", async () => {
		const app = startApp({ publicUrl });
		const clientId = await registerClient(app);
		const cookie = cookieFrom(await signUp(app, credentials("ada")));
		const verifier = randomBytes(32).toString("base64url");
		const { code, state } = await grantCode(
			app,
			clientId,
			verifier,
			cookie,
			"opaque-state",
		);
		expect(state).toBe("opaque-state");
		const exchange = {
			grant_type: "authorization_code",
			client_id: clientId,
			redirect_uri: redirectUri,
			code_verifier: verifier,
			code,
			resource,
		};

		expect((await token(app, exchange)).status).toBe(200);
		const replay = await token(app, exchange);
		expect(replay.status).toBe(400);
		expect(await replay.json()).toMatchObject({ error: "invalid_grant" });
	});

	it.each([
		["a wrong PKCE verifier", { code_verifier: "x".repeat(43) }],
		["a different redirect URI", { redirect_uri: "http://127.0.0.1:9/cb" }],
		["a missing PKCE verifier", { code_verifier: undefined }],
	])("refuses to exchange a code with %s", async (_label, override) => {
		const app = startApp({ publicUrl });
		const clientId = await registerClient(app);
		const cookie = cookieFrom(await signUp(app, credentials("ada")));
		const verifier = randomBytes(32).toString("base64url");
		const { code } = await grantCode(app, clientId, verifier, cookie);
		const input = {
			grant_type: "authorization_code",
			client_id: clientId,
			redirect_uri: redirectUri,
			code_verifier: verifier,
			code,
			resource,
			...override,
		};
		const response = await token(
			app,
			Object.fromEntries(
				Object.entries(input).filter(([, value]) => value !== undefined),
			) as Record<string, string>,
		);

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: expect.any(String) });
	});

	it("revokes the token family when a rotated refresh token is reused after the replay window", async () => {
		// The replay response recalculates the lifetime in whole seconds.
		vi.useFakeTimers({
			toFake: ["Date"],
			now: Math.floor(Date.now() / 1000) * 1000,
		});
		onTestFinished(() => {
			vi.useRealTimers();
		});

		const app = startApp({ publicUrl });
		const clientId = await registerClient(app);
		const cookie = cookieFrom(await signUp(app, credentials("ada")));
		const verifier = randomBytes(32).toString("base64url");
		const { code } = await grantCode(app, clientId, verifier, cookie);
		const tokens = await exchangeToken(app, {
			grant_type: "authorization_code",
			client_id: clientId,
			redirect_uri: redirectUri,
			code_verifier: verifier,
			code,
			resource,
		});
		const old = {
			grant_type: "refresh_token",
			client_id: clientId,
			refresh_token: tokens.refresh_token,
		};
		const rotated = await exchangeToken(app, old);
		// Better Auth's MCP plugin answers a retry of the same refresh with the same
		// successor for 30 seconds, so a lost response does not strand the client.
		const retry = await exchangeToken(app, old);
		expect(retry.refresh_token).toBe(rotated.refresh_token);

		vi.setSystemTime(Date.now() + 31_000);
		const reuse = await token(app, old);
		expect(reuse.status).toBe(400);
		expect(await reuse.json()).toMatchObject({ error: "invalid_grant" });
		const successor = await token(app, {
			...old,
			refresh_token: rotated.refresh_token,
		});
		expect(successor.status).toBe(400);
	});

	it("replaces the signing key after 90 days and still publishes the old one", async () => {
		vi.useFakeTimers({
			toFake: ["Date"],
			now: Math.floor(Date.now() / 1000) * 1000,
		});
		onTestFinished(() => {
			vi.useRealTimers();
		});

		const app = startApp({ publicUrl });
		const user = credentials("ada");
		const cookie = cookieFrom(await signUp(app, user));
		const first = await issueTokens(app, await registerClient(app), cookie);

		vi.setSystemTime(Date.now() + 91 * 86_400_000);
		const second = await issueTokens(
			app,
			await registerClient(app),
			cookieFrom(await signIn(app, user)),
		);

		expect(keyId(second.access_token)).not.toBe(keyId(first.access_token));
		const { keys } = (await (await app.request("/api/auth/jwks")).json()) as {
			keys: { kid: string }[];
		};
		expect(keys.map((key) => key.kid)).toEqual(
			expect.arrayContaining([
				keyId(first.access_token),
				keyId(second.access_token),
			]),
		);
	});

	it("refuses an authorization request for another resource", async () => {
		const app = startApp({ publicUrl });
		const clientId = await registerClient(app);
		const cookie = cookieFrom(await signUp(app, credentials("ada")));
		const query = new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			resource: "https://other.example/mcp",
			code_challenge: createHash("sha256").update("v").digest("base64url"),
			code_challenge_method: "S256",
		});
		const response = await app.request(`${oauth}/authorize?${query}`, {
			headers: { cookie },
		});

		const location = response.headers.get("location") ?? "";
		expect(new URL(location, publicUrl).searchParams.get("error")).toBe(
			"invalid_target",
		);
	});

	it("does not route the server-only client administration endpoints", async () => {
		const app = startApp({ publicUrl });
		const cookie = cookieFrom(await signUp(app, credentials("ada")));
		for (const path of [
			"/api/auth/admin/oauth2/create-client",
			"/api/auth/admin/oauth2/resources",
		]) {
			expect((await post(app, path, registration, cookie)).status).toBe(404);
		}
	});

	it.each([
		["no body", "null"],
		[
			"a string redirect list",
			'{"token_endpoint_auth_method":"none","redirect_uris":"https://a.example/cb"}',
		],
	])("answers 400 to a registration with %s", async (_label, body) => {
		const app = startApp({ publicUrl });
		const response = await app.request(`${oauth}/register`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body,
		});

		expect(response.status).toBe(400);
	});

	it("rate-limits registration", async () => {
		const app = startApp({ publicUrl });
		for (let i = 0; i < 5; i++) await registerClient(app);

		const response = await post(app, `${oauth}/register`, registration);
		expect(response.status).toBe(429);
		expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
	});

	it("does not offer the JWT plugin's session token endpoint", async () => {
		const app = startApp({ publicUrl });
		const signedIn = await signUp(app, credentials("ada"));
		expect(signedIn.status).toBe(200);
		const response = await app.request("/api/auth/token", {
			headers: { cookie: cookieFrom(signedIn) },
		});

		expect(response.status).toBe(404);
	});

	it("does not expose managed client writes", async () => {
		const app = startApp({ publicUrl });
		const signedIn = await signUp(app, credentials("ada"));
		expect(signedIn.status).toBe(200);
		const cookie = cookieFrom(signedIn);
		for (const action of ["create-client", "update-client"]) {
			const response = await post(
				app,
				`${oauth}/${action}`,
				registration,
				cookie,
			);
			expect(response.status).toBe(404);
		}
	});

	it("keeps the web app available without publishing OAuth routes when the public URL is unset", async () => {
		const app = startApp();

		expect((await app.request("/api/health")).status).toBe(200);
		for (const path of [
			"/.well-known/oauth-protected-resource",
			"/.well-known/oauth-authorization-server",
			`${oauth}/authorize`,
			"/api/auth/jwks",
		]) {
			expect((await app.request(path)).status).toBe(404);
		}
		expect((await post(app, `${oauth}/register`, registration)).status).toBe(
			404,
		);
	});

	it.each(["http://dbvision.example", "https://dbvision.example/path"])(
		"refuses an unsafe or unsupported public URL (%s)",
		(url) => {
			expect(() => startApp({ publicUrl: url })).toThrow(/https|origin/i);
		},
	);
});
