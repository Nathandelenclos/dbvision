import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp, requireMcpAuth } from "@better-auth/mcp";
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { symmetricDecrypt } from "better-auth/crypto";
import { jwt } from "better-auth/plugins";
import { and, eq, inArray, ne } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { readOrCreateSecretFile } from "../crypto/secret-file.ts";
import type { MetadataDatabase } from "../db/index.ts";
import * as schema from "../db/schema.ts";
import { demoAuthPaths } from "../demo/application/index.ts";
import { withDeferredMcpConsent } from "./mcp-consent.ts";

export type AuthOptions = {
	secret: string;
	publicUrl?: string;
	hasMcpGrant: (userId: string, clientId: string) => boolean;
	/** Keeps sign-up open after the first user (`DBVISION_ALLOW_SIGNUP=true`). */
	allowSignUp: boolean;
	/** A public demo (`DBVISION_DEMO_MODE=true`): one shared account that nobody can change (ADR-0019). */
	demoMode?: boolean;
	/** Offline demo bootstrap must not log raw adapter errors. */
	disableLogging?: boolean;
};

/** The token signing key is replaced every 90 days; Better Auth keeps publishing the old one for its 30-day grace period. */
const signingKeyLifetimeSeconds = 90 * 24 * 60 * 60;

function registrationPolicy() {
	const windowMs = 60_000;
	const maximum = 5;
	let requests = 0;
	let resetAt = 0;

	return createAuthMiddleware(async (ctx) => {
		if (ctx.path !== "/oauth2/register") return;
		// In this single-instance app, use a shared limit independent of proxy headers.
		const now = performance.now();
		if (now >= resetAt) {
			requests = 0;
			resetAt = now + windowMs;
		}
		if (requests >= maximum) {
			throw new APIError(
				"TOO_MANY_REQUESTS",
				{ error: "temporarily_unavailable" },
				{
					"Retry-After": String(Math.ceil((resetAt - now) / 1000)),
					"Cache-Control": "no-store",
				},
			);
		}
		requests++;
		// Hooks run before Better Auth validates the body, so check its shape first.
		const body: Record<string, unknown> | null =
			typeof ctx.body === "object" && !Array.isArray(ctx.body)
				? ctx.body
				: null;
		if (body?.token_endpoint_auth_method !== "none") {
			throw new APIError("BAD_REQUEST", {
				error: "invalid_client_metadata",
				error_description:
					"Dynamic registration requires token_endpoint_auth_method none.",
			});
		}
		if (body.backchannel_logout_uri !== undefined) {
			throw new APIError("BAD_REQUEST", {
				error: "invalid_client_metadata",
				error_description:
					"Back-channel logout is unavailable for dynamic registration.",
			});
		}
		// Better Auth enforces the exact loopback hosts for HTTP and validates the URIs.
		const redirects = body.redirect_uris ?? [];
		if (
			!Array.isArray(redirects) ||
			redirects.some(
				(uri) => typeof uri !== "string" || !/^https?:\/\//i.test(uri),
			)
		) {
			throw new APIError("BAD_REQUEST", {
				error: "invalid_redirect_uri",
				error_description: "Redirect URIs require HTTPS or loopback HTTP.",
			});
		}
	});
}

/**
 * A demo keeps signing in, reading the current session and signing out. Every other Better
 * Auth endpoint is refused before it runs: sign-up, profile, email and password changes,
 * password resets, session listing and revocation, account deletion.
 */
function demoPolicy() {
	return createAuthMiddleware(async (ctx) => {
		if (!demoAuthPaths.has(ctx.path))
			throw new APIError("FORBIDDEN", { message: "Unavailable in demo mode" });
	});
}

export function createAuth(db: MetadataDatabase, options: AuthOptions) {
	const publicUrl = options.publicUrl
		? URL.parse(options.publicUrl)
		: undefined;
	if (
		options.publicUrl &&
		(!publicUrl || publicUrl.href !== `${publicUrl.origin}/`)
	) {
		throw new Error(
			"BETTER_AUTH_URL must be an origin with no credentials, path, query, or fragment.",
		);
	}
	const baseURL = publicUrl?.origin;
	const demoMode = options.demoMode ?? false;
	const disableLogging = demoMode || options.disableLogging;
	// A demo serves no OAuth and no MCP, whatever its origin.
	const oauth = Boolean(baseURL) && !demoMode;
	return betterAuth({
		baseURL,
		database: (authOptions: BetterAuthOptions) =>
			withDeferredMcpConsent(
				drizzleAdapter(db, { provider: "sqlite", schema })(authOptions),
				options.hasMcpGrant,
			),
		secret: options.secret,
		emailAndPassword: { enabled: true },
		advanced: demoMode
			? { disableOriginCheck: false, disableCSRFCheck: false }
			: undefined,
		disabledPaths: [
			"/token",
			"/oauth2/create-client",
			"/oauth2/update-client",
			"/oauth2/delete-consent",
			"/oauth2/update-consent",
		],
		// Better Auth can log untrusted URLs and raw adapter errors.
		logger: disableLogging
			? { disabled: true }
			: baseURL
				? undefined
				: {
						log(level, message, ...args) {
							// main.ts already logs why this deployment has no configured origin.
							if (
								level === "warn" &&
								message.startsWith("[better-auth] Base URL is not set.")
							)
								return;
							console[level](message, ...args);
						},
					},
		plugins: oauth
			? [
					jwt({
						disableSettingJwtHeader: true,
						jwt: { issuer: baseURL },
						jwks: { rotationInterval: signingKeyLifetimeSeconds },
					}),
					mcp({
						loginPage: "/login",
						consentPage: "/consent",
						resource: `${baseURL}/mcp`,
						allowDynamicClientRegistration: true,
						allowUnauthenticatedClientRegistration: true,
						clientRegistrationDefaultApplicationType: "infer",
						rateLimit: { register: false },
					}),
					cimd({
						fetchClientMetadataResource,
						metadataProfile: "mcp-2026-07-28",
					}),
				]
			: [],
		hooks: demoMode
			? { before: demoPolicy() }
			: oauth
				? { before: registrationPolicy() }
				: undefined,
		databaseHooks: {
			user: {
				create: {
					// ponytail: count then insert is not atomic; two simultaneous first sign-ups can both pass.
					before: async () => {
						if (!(await isSignUpOpen(db, options.allowSignUp, demoMode))) {
							throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
						}
					},
				},
			},
		},
	});
}

export type Auth = ReturnType<typeof createAuth>;

export async function createAuthForStartup(
	db: MetadataDatabase,
	options: AuthOptions,
	warn: (message: string) => void,
): Promise<Auth> {
	const auth = createAuth(db, options);
	// Without a public origin, or on a demo, the jwt plugin is not mounted and never reads `jwks`.
	if (!options.publicUrl || options.demoMode) return auth;

	const { jwks } = schema;
	const rows = db
		.select({ id: jwks.id, privateKey: jwks.privateKey })
		.from(jwks)
		.all();
	if (rows.length === 0) return auth;

	const { secretConfig } = await auth.$context;
	const unreadableIds: string[] = [];
	for (const { id, privateKey } of rows) {
		let data: unknown;
		try {
			data = JSON.parse(privateKey);
		} catch (error) {
			if (!(error instanceof SyntaxError)) throw error;
		}
		if (typeof data !== "string")
			throw new Error("Invalid stored signing key format.");

		try {
			await symmetricDecrypt({ key: secretConfig, data });
		} catch (error) {
			// Better Auth 1.7.29 and its cipher expose these errors without codes.
			if (
				!(error instanceof Error) ||
				!(
					error.message === "invalid tag" ||
					/^Secret version \d+ not found in keys \(key may have been retired\)$/.test(
						error.message,
					) ||
					error.message.startsWith("Cannot decrypt legacy bare-hex payload:")
				)
			) {
				// A decoder error can include stored key bytes in its message.
				throw new Error("Could not check the stored signing key.");
			}
			unreadableIds.push(id);
		}
	}

	if (unreadableIds.length > 0) {
		const { changes: removedKeys } = db
			.delete(jwks)
			.where(inArray(jwks.id, unreadableIds))
			.run();
		if (removedKeys > 0)
			warn(
				JSON.stringify({
					message:
						"Removed signing keys that the current auth secret could not decrypt. Affected MCP clients must refresh their tokens or sign in again.",
					removedKeys,
				}),
			);
	}
	return auth;
}

export function protectMcp(
	auth: Auth,
	resource: URL,
	resolveGrant: (
		userId: string,
		clientId: string,
	) => readonly string[] | undefined,
	handle: (
		request: Request,
		options: { authInfo: AuthInfo },
	) => Response | Promise<Response>,
) {
	const resourceMetadataUrl = new URL(
		`/.well-known/oauth-protected-resource${resource.pathname}`,
		resource,
	).href;
	const authenticated = requireMcpAuth(
		auth,
		(request, claims) => {
			const { sub, azp, scope, exp } = claims;
			const token = request.headers
				.get("authorization")
				?.trim()
				.split(/\s+/, 2)[1];
			function invalidToken() {
				const message = "Invalid access token";
				const challenge = createResourceServerChallenge(
					new APIError("UNAUTHORIZED", { error: "invalid_token", message }),
					resource.href,
					{ request },
				);
				return Response.json(
					{ jsonrpc: "2.0", error: { code: -32_000, message }, id: null },
					{ status: 401, headers: challenge?.headers },
				);
			}
			if (
				typeof sub !== "string" ||
				!sub ||
				typeof azp !== "string" ||
				!azp ||
				!token ||
				typeof exp !== "number"
			)
				return invalidToken();
			const connectionIds = resolveGrant(sub, azp);
			if (!connectionIds) return invalidToken();
			return handle(request, {
				authInfo: {
					token,
					clientId: azp,
					scopes:
						typeof scope === "string" ? scope.split(/\s+/).filter(Boolean) : [],
					expiresAt: exp,
					resource,
					resourceMetadataUrl,
					extra: { userId: sub, connectionIds },
				},
			});
		},
		{ issuer: resource.origin, resource: resource.href },
	);

	return async (request: Request) => {
		try {
			return await authenticated(request);
		} catch {
			console.error("MCP request failed");
			return Response.json({ error: "Internal Server Error" }, { status: 500 });
		}
	};
}

/** How many accounts can sign in. */
export function countAccounts(db: MetadataDatabase) {
	return db.$count(schema.user);
}

/** Checks the same credential identity as Better Auth's email sign-in, without reading the hash. */
export function hasEmailPasswordAccount(db: MetadataDatabase): boolean {
	const { account, user } = schema;
	return Boolean(
		db
			.select({ id: account.id })
			.from(account)
			.innerJoin(user, eq(user.id, account.userId))
			.where(
				and(
					eq(account.providerId, "credential"),
					eq(account.accountId, user.id),
					ne(account.password, ""),
				),
			)
			.get(),
	);
}

/**
 * Sign-up is open until the first user exists, then only when explicitly allowed. A demo
 * never opens it, even on an empty database.
 */
export async function isSignUpOpen(
	db: MetadataDatabase,
	allowSignUp: boolean,
	demoMode = false,
) {
	return !demoMode && (allowSignUp || (await countAccounts(db)) === 0);
}

const minSecretLength = 32;

/**
 * Returns `envSecret` when set. Otherwise reads `<dataDir>/auth-secret`,
 * generating it (mode 0600) on first start.
 * To revoke every session, set a new `BETTER_AUTH_SECRET` or delete the file, then restart.
 * Startup removes MCP signing keys that the current secret can no longer decrypt.
 */
export function loadAuthSecret(dataDir: string, envSecret?: string) {
	if (envSecret) return checkedSecret(envSecret, "BETTER_AUTH_SECRET");
	const file = join(dataDir, "auth-secret");
	return checkedSecret(
		readOrCreateSecretFile(file, () => randomBytes(32).toString("base64url")),
		file,
	);
}

function checkedSecret(secret: string, source: string) {
	if (secret.length < minSecretLength) {
		throw new Error(
			`The auth secret from ${source} must be at least ${minSecretLength} characters long.`,
		);
	}
	return secret;
}

export type SessionVariables = {
	user: Auth["$Infer"]["Session"]["user"];
	session: Auth["$Infer"]["Session"]["session"];
};

/** Answers 401 without a valid session, otherwise exposes `user` and `session` on the context. */
export function requireSession(auth: Auth) {
	return createMiddleware<{ Variables: SessionVariables }>(async (c, next) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		c.set("user", session.user);
		c.set("session", session.session);
		await next();
	});
}
