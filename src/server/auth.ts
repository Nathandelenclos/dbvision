import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { createMiddleware } from "hono/factory";
import type { MetadataDatabase } from "./db/index.ts";
import * as schema from "./db/schema.ts";

export type AuthOptions = {
	secret: string;
	/** Keeps sign-up open after the first user (`DBVISION_ALLOW_SIGNUP=true`). */
	allowSignUp: boolean;
};

export function createAuth(db: MetadataDatabase, options: AuthOptions) {
	return betterAuth({
		database: drizzleAdapter(db, { provider: "sqlite", schema }),
		secret: options.secret,
		emailAndPassword: { enabled: true },
		databaseHooks: {
			user: {
				create: {
					// ponytail: count then insert is not atomic; two simultaneous first sign-ups can both pass.
					before: async () => {
						if (!(await isSignUpOpen(db, options.allowSignUp))) {
							throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
						}
					},
				},
			},
		},
	});
}

export type Auth = ReturnType<typeof createAuth>;

/** Sign-up is open until the first user exists, then only when explicitly allowed. */
export async function isSignUpOpen(db: MetadataDatabase, allowSignUp: boolean) {
	return allowSignUp || (await db.$count(schema.user)) === 0;
}

const minSecretLength = 32;

/**
 * Returns `envSecret` when set. Otherwise reads `<dataDir>/auth-secret`,
 * generating it (mode 0600) on first start.
 * To revoke every session, set a new `BETTER_AUTH_SECRET` or delete the file, then restart.
 */
export function loadAuthSecret(dataDir: string, envSecret?: string) {
	if (envSecret) return checkedSecret(envSecret, "BETTER_AUTH_SECRET");
	const file = join(dataDir, "auth-secret");
	try {
		return checkedSecret(readFileSync(file, "utf8"), file);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const secret = randomBytes(32).toString("base64url");
	writeFileSync(file, secret, { mode: 0o600, flag: "wx" });
	return secret;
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
