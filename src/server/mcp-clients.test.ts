import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { assert, expect, it, onTestFinished, vi } from "vitest";
import { openDatabase } from "./db/index.ts";
import {
	connection,
	mcpGrant,
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
} from "./db/schema.ts";
import {
	type App,
	cookieFrom,
	credentials,
	newDataDir,
	post,
	send,
	signUp,
	startApp,
} from "./testing/app.ts";

const publicUrl = "http://localhost";
const oauth = "/api/auth/oauth2";
const mcp = "/api/mcp";
const redirectUri = "http://127.0.0.1:8080/callback";
const resource = `${publicUrl}/mcp`;

function start() {
	const dataDir = newDataDir();
	const app = startApp({ dataDir, publicUrl, allowSignUp: true });
	const db = openDatabase(dataDir);
	onTestFinished(() => {
		db.$client.close();
	});
	return { app, db };
}

async function signUpUser(app: App, name: string) {
	const response = await signUp(app, credentials(name));
	expect(response.status).toBe(200);
	const { user } = (await response.json()) as { user: { id: string } };
	return { id: user.id, cookie: cookieFrom(response) };
}

async function authorize(
	app: App,
	clientId: string,
	cookie: string,
	prompt = "consent",
) {
	const verifier = randomBytes(32).toString("base64url");
	const query = new URLSearchParams({
		client_id: clientId,
		...(prompt ? { prompt } : {}),
		redirect_uri: redirectUri,
		response_type: "code",
		scope: "offline_access",
		resource,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	});
	const response = await app.request(`${oauth}/authorize?${query}`, {
		headers: { cookie },
	});
	const location = response.headers.get("location");
	assert(location);
	const consent = new URL(location, publicUrl);
	expect(consent.pathname).toBe("/consent");
	return { oauthQuery: consent.search.slice(1), verifier };
}

async function register(app: App) {
	const response = await post(app, `${oauth}/register`, {
		client_name: "MCP client",
		client_uri: "https://example.com",
		redirect_uris: [redirectUri],
		token_endpoint_auth_method: "none",
		grant_types: ["authorization_code", "refresh_token"],
	});
	expect(response.status).toBe(201);
	return ((await response.json()) as { client_id: string }).client_id;
}

it("replaces a grant using the signed client and owned connections, preserving its dates", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const ben = await signUpUser(app, "ben");
	const [first, second, foreign] = [randomUUID(), randomUUID(), randomUUID()];
	db.insert(connection)
		.values([
			{ id: first, userId: ada.id, name: "First", engine: "sqlite" },
			{ id: second, userId: ada.id, name: "Second", engine: "sqlite" },
			{ id: foreign, userId: ben.id, name: "Foreign", engine: "sqlite" },
		])
		.run();
	const clientId = await register(app);
	const { oauthQuery } = await authorize(app, clientId, ada.cookie);
	const path = `${mcp}/access`;
	const grant = (connectionIds: string[]) =>
		post(app, path, { oauthQuery, connectionIds }, ada.cookie);

	expect((await grant([])).status).toBe(400);
	expect((await grant([first, foreign])).status).toBe(404);
	expect((await grant([first, randomUUID()])).status).toBe(404);
	expect(
		(
			await post(
				app,
				path,
				{ oauthQuery: `${oauthQuery}&state=changed`, connectionIds: [first] },
				ada.cookie,
			)
		).status,
	).toBe(400);
	vi.setSystemTime(new Date(Date.now() + 30 * 60_000));
	try {
		expect((await grant([first])).status).toBe(400);
	} finally {
		vi.useRealTimers();
	}

	expect((await grant([first])).status).toBe(200);
	const lastUsedAt = new Date();
	db.update(mcpGrant)
		.set({ lastUsedAt })
		.where(eq(mcpGrant.userId, ada.id))
		.run();
	const list = () => send(app, "GET", `${mcp}/clients`, undefined, ada.cookie);
	const [original] = await (await list()).json();
	expect(original).toMatchObject({
		clientId,
		connections: [{ id: first, name: "First" }],
		lastUsedAt: lastUsedAt.toISOString(),
	});

	expect((await grant([second, second])).status).toBe(200);
	expect(await (await list()).json()).toEqual([
		{ ...original, connections: [{ id: second, name: "Second" }] },
	]);
	db.delete(connection).where(eq(connection.id, second)).run();
	expect(await (await list()).json()).toEqual([
		{ ...original, connections: [] },
	]);
	expect(
		(
			await send(
				app,
				"DELETE",
				`${mcp}/clients/${clientId}`,
				undefined,
				ada.cookie,
			)
		).status,
	).toBe(204);
	db.delete(oauthClient).where(eq(oauthClient.clientId, clientId)).run();
	expect((await grant([first])).status).toBe(404);
});

it("lists and revokes each user's clients without changing another user or client", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const ben = await signUpUser(app, "ben");
	const clientId = await register(app);
	const otherId = "https://example.com/client.json";
	db.insert(oauthClient)
		.values({
			id: randomUUID(),
			clientId: otherId,
			clientDiscoveryId: "cimd",
			redirectUris: [],
		})
		.run();
	const now = new Date();
	const scopes = ["offline_access"];
	const untouched = [
		{ userId: ben.id, clientId },
		{ userId: ada.id, clientId: otherId },
	];
	for (const scope of untouched) {
		db.insert(mcpGrant)
			.values({ ...scope, createdAt: now })
			.run();
		db.insert(oauthConsent)
			.values({
				...scope,
				id: randomUUID(),
				scopes,
				createdAt: now,
				updatedAt: now,
			})
			.run();
		db.insert(oauthRefreshToken)
			.values({
				...scope,
				id: randomUUID(),
				token: randomUUID(),
				scopes,
				createdAt: now,
				expiresAt: now,
			})
			.run();
	}
	const connectionId = randomUUID();
	db.insert(connection)
		.values({
			id: connectionId,
			name: "Orders",
			engine: "sqlite",
			userId: ada.id,
		})
		.run();
	const { oauthQuery, verifier } = await authorize(app, clientId, ada.cookie);
	const consent = await post(
		app,
		`${mcp}/access`,
		{ oauthQuery, connectionIds: [connectionId] },
		ada.cookie,
	);
	expect(consent.status).toBe(200);
	const code = new URL((await consent.json()).url).searchParams.get("code");
	assert(code);
	const token = (body: Record<string, string>) =>
		app.request(`${oauth}/token`, {
			method: "POST",
			body: new URLSearchParams(body),
		});
	const exchanged = await token({
		client_id: clientId,
		grant_type: "authorization_code",
		code,
		code_verifier: verifier,
		redirect_uri: redirectUri,
		resource,
	});
	expect(exchanged.status).toBe(200);
	const { refresh_token } = (await exchanged.json()) as {
		refresh_token: string;
	};
	expect(Boolean(refresh_token)).toBe(true);
	for (const scope of [...untouched, { userId: ada.id, clientId }]) {
		db.insert(oauthAccessToken)
			.values({
				...scope,
				id: randomUUID(),
				token: randomUUID(),
				scopes,
				createdAt: now,
				expiresAt: now,
			})
			.run();
	}

	const list = (cookie: string) =>
		send(app, "GET", `${mcp}/clients`, undefined, cookie);
	const revoke = (id: string, cookie: string) =>
		send(
			app,
			"DELETE",
			`${mcp}/clients/${encodeURIComponent(id)}`,
			undefined,
			cookie,
		);
	expect((await list("")).status).toBe(401);
	expect((await revoke(clientId, "")).status).toBe(401);
	expect(await (await list(ada.cookie)).json()).toEqual(
		expect.arrayContaining([
			{
				clientId,
				name: "MCP client",
				website: "https://example.com",
				registration: "dcr",
				scopes,
				connections: [{ id: connectionId, name: "Orders" }],
				authorizedAt: expect.any(String),
				lastUsedAt: null,
			},
			expect.objectContaining({
				clientId: otherId,
				registration: "cimd",
				connections: [],
			}),
		]),
	);
	expect(await (await list(ben.cookie)).json()).toEqual([
		expect.objectContaining({ clientId, connections: [] }),
	]);
	expect((await revoke(otherId, ben.cookie)).status).toBe(404);

	db.$client.exec(`
		CREATE TRIGGER fail_revocation BEFORE DELETE ON oauth_refresh_token
		BEGIN SELECT RAISE(ABORT, 'test write failure'); END
	`);
	expect((await revoke(clientId, ada.cookie)).status).toBe(500);
	expect(await db.$count(mcpGrant)).toBe(3);
	for (const table of [oauthConsent, oauthAccessToken, oauthRefreshToken])
		expect(await db.$count(table)).toBe(3);
	db.$client.exec("DROP TRIGGER fail_revocation");

	expect((await revoke(clientId, ada.cookie)).status).toBe(204);
	expect((await revoke(clientId, ada.cookie)).status).toBe(404);
	expect(await (await list(ada.cookie)).json()).toEqual([
		expect.objectContaining({ clientId: otherId }),
	]);
	for (const table of [oauthConsent, oauthAccessToken, oauthRefreshToken]) {
		expect(
			db
				.select({ userId: table.userId, clientId: table.clientId })
				.from(table)
				.all(),
		).toEqual(expect.arrayContaining(untouched));
		expect(await db.$count(table)).toBe(2);
	}
	const refresh = await token({
		grant_type: "refresh_token",
		client_id: clientId,
		refresh_token,
	});
	expect(refresh.status).toBe(400);
	expect(await refresh.json()).toMatchObject({ error: "invalid_grant" });
	expect((await revoke(otherId, ada.cookie)).status).toBe(204);
});

it.each(["delete-consent", "update-consent"])(
	"disables OAuth %s",
	async (path) => {
		const { app, db } = start();
		const { id: userId, cookie } = await signUpUser(app, "ada");
		const clientId = await register(app);
		const id = randomUUID();
		const now = new Date();
		db.insert(oauthConsent)
			.values({
				id,
				userId,
				clientId,
				scopes: ["offline_access"],
				createdAt: now,
				updatedAt: now,
			})
			.run();
		const response = await post(
			app,
			`${oauth}/${path}`,
			{ id, update: { scopes: [] } },
			cookie,
		);
		expect(response.status).toBe(404);
		expect(db.select().from(oauthConsent).get()?.scopes).toEqual([
			"offline_access",
		]);
	},
);

it("keeps the previous grant and consent when Better Auth cannot issue a code", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const clientId = await register(app);
	const ids = [randomUUID(), randomUUID()];
	db.insert(connection)
		.values(
			ids.map((id) => ({
				id,
				userId: ada.id,
				name: id,
				engine: "sqlite" as const,
			})),
		)
		.run();
	const submit = (oauthQuery: string, connectionIds: string[]) =>
		post(app, `${mcp}/access`, { oauthQuery, connectionIds }, ada.cookie);
	const { oauthQuery } = await authorize(app, clientId, ada.cookie);
	const grant = await submit(oauthQuery, ids.slice(0, 1));
	expect(grant.status).toBe(200);
	expect(
		new URL((await grant.json()).url).searchParams.get("code"),
	).toBeTruthy();
	const previousConsent = db.select().from(oauthConsent).get();
	const { oauthQuery: retry } = await authorize(app, clientId, ada.cookie);
	db.update(oauthClient)
		.set({ redirectUris: ["http://127.0.0.1:8080/other"] })
		.where(eq(oauthClient.clientId, clientId))
		.run();

	const failed = await submit(retry, ids.slice(1));
	expect(failed.status).toBe(400);
	expect(db.select().from(oauthConsent).get()).toEqual(previousConsent);
	const [client] = await (
		await send(app, "GET", `${mcp}/clients`, undefined, ada.cookie)
	).json();
	expect(client.connections.map(({ id }: { id: string }) => id)).toEqual(
		ids.slice(0, 1),
	);

	db.update(oauthClient)
		.set({ redirectUris: [redirectUri] })
		.where(eq(oauthClient.clientId, clientId))
		.run();
	expect((await submit(retry, ids.slice(1))).status).toBe(200);
	const [updated] = await (
		await send(app, "GET", `${mcp}/clients`, undefined, ada.cookie)
	).json();
	expect(updated.connections.map(({ id }: { id: string }) => id)).toEqual(
		ids.slice(1),
	);
});

it("never leaves consent without a grant if persistence fails", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const clientId = await register(app);
	const id = randomUUID();
	db.insert(connection)
		.values({ id, userId: ada.id, name: "Orders", engine: "sqlite" })
		.run();
	const { oauthQuery } = await authorize(app, clientId, ada.cookie);
	expect(
		(
			await post(
				app,
				`${oauth}/consent`,
				{ accept: true, oauth_query: oauthQuery },
				ada.cookie,
			)
		).status,
	).toBe(400);
	expect(await db.$count(oauthConsent)).toBe(0);
	db.$client.exec(`
        CREATE TRIGGER fail_grant BEFORE INSERT ON mcp_grant_connection
        BEGIN SELECT RAISE(ABORT, 'test write failure'); END
    `);
	expect(
		(
			await post(
				app,
				`${mcp}/access`,
				{ oauthQuery, connectionIds: [id] },
				ada.cookie,
			)
		).status,
	).toBe(500);
	expect(await db.$count(oauthConsent)).toBe(0);
	expect(await db.$count(mcpGrant)).toBe(0);
	await authorize(app, clientId, ada.cookie, "");
});

it("asks for connections when an older OAuth consent has no grant", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const clientId = await register(app);
	const id = randomUUID();
	const createdAt = new Date();
	db.insert(oauthConsent)
		.values({
			id,
			clientId,
			userId: ada.id,
			scopes: ["offline_access"],
			resources: [resource],
			createdAt,
			updatedAt: createdAt,
		})
		.run();
	const { oauthQuery } = await authorize(app, clientId, ada.cookie, "");
	const connectionId = randomUUID();
	db.insert(connection)
		.values({
			id: connectionId,
			userId: ada.id,
			name: "Orders",
			engine: "sqlite",
		})
		.run();
	const granted = await post(
		app,
		`${mcp}/access`,
		{ oauthQuery, connectionIds: [connectionId] },
		ada.cookie,
	);
	expect(granted.status).toBe(200);
	expect(await db.$count(mcpGrant)).toBe(1);
	expect(db.select({ id: oauthConsent.id }).from(oauthConsent).all()).toEqual([
		{ id },
	]);
});

it("writes no consent or grant when the user denies", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const clientId = await register(app);
	const { oauthQuery } = await authorize(app, clientId, ada.cookie);
	const denied = await post(
		app,
		`${oauth}/consent`,
		{ accept: false, oauth_query: oauthQuery },
		ada.cookie,
	);
	expect(denied.status).toBe(200);
	expect(new URL((await denied.json()).url).searchParams.get("error")).toBe(
		"access_denied",
	);
	expect(await db.$count(oauthConsent)).toBe(0);
	expect(await db.$count(mcpGrant)).toBe(0);
});

it("keeps one consent and one grant when two authorizations race", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const clientId = await register(app);
	const ids = [randomUUID(), randomUUID()];
	db.insert(connection)
		.values(
			ids.map((id) => ({
				id,
				userId: ada.id,
				name: id,
				engine: "sqlite" as const,
			})),
		)
		.run();
	const granted = async () => {
		const [client] = await (
			await send(app, "GET", `${mcp}/clients`, undefined, ada.cookie)
		).json();
		return (client?.connections ?? []).map(({ id }: { id: string }) => id);
	};

	for (const round of [1, 2]) {
		const [first, second] = await Promise.all([
			authorize(app, clientId, ada.cookie),
			authorize(app, clientId, ada.cookie),
		]);
		assert(first && second);
		const sets = [[ids[0] as string], [ids[1] as string]];
		const results = await Promise.all(
			[first, second].map(async ({ oauthQuery }, index) => ({
				set: sets[index] as string[],
				response: await post(
					app,
					`${mcp}/access`,
					{ oauthQuery, connectionIds: sets[index] },
					ada.cookie,
				),
			})),
		);
		const won = results.filter(({ response }) => response.status === 200);
		expect(won.length, `round ${round}`).toBeGreaterThan(0);
		for (const { response } of results)
			expect([200, 409]).toContain(response.status);
		expect(await db.$count(oauthConsent)).toBe(1);
		expect(await db.$count(mcpGrant)).toBe(1);
		expect(won.map(({ set }) => set)).toContainEqual(await granted());
	}
});

it("skips the consent page once the grant and its consent are saved", async () => {
	const { app, db } = start();
	const ada = await signUpUser(app, "ada");
	const clientId = await register(app);
	const id = randomUUID();
	db.insert(connection)
		.values({ id, userId: ada.id, name: "Orders", engine: "sqlite" })
		.run();
	const { oauthQuery } = await authorize(app, clientId, ada.cookie);
	expect(
		(
			await post(
				app,
				`${mcp}/access`,
				{ oauthQuery, connectionIds: [id] },
				ada.cookie,
			)
		).status,
	).toBe(200);

	const query = new URLSearchParams(oauthQuery);
	const again = await app.request(
		`${oauth}/authorize?${new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			scope: "offline_access",
			resource,
			code_challenge: query.get("code_challenge") ?? "",
			code_challenge_method: "S256",
		})}`,
		{ headers: { cookie: ada.cookie } },
	);
	expect(again.headers.get("location")).toMatch(
		new RegExp(`^${redirectUri}\\?.*code=`),
	);
});
