import { createHash, randomBytes } from "node:crypto";
import { assert, describe, expect, it } from "vitest";
import {
	type App,
	cookieFrom,
	credentials,
	post,
	signUp,
	startApp,
} from "../testing/app.ts";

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

describe("OAuth for MCP clients", () => {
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
			`${oauth}/consent`,
			{ accept: true, oauth_query: consentUrl.search.slice(1) },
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
