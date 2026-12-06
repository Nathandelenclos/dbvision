import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { type AppDeps, createApp } from "../app.ts";
import { createAuth, isSignUpOpen } from "../auth/auth.ts";
import { createSecretBox } from "../crypto/secret-box.ts";
import { type MetadataDatabase, openDatabase } from "../db/index.ts";
import { execution } from "../db/schema.ts";
import { createDrizzleGrants } from "../mcp/infrastructure/drizzle-grants.ts";

/** A data directory removed when the current test ends. */
export function newDataDir() {
	const dataDir = mkdtempSync(join(tmpdir(), "dbvision-app-"));
	onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
	return dataDir;
}

export function newSecret() {
	return randomBytes(32).toString("base64url");
}

/** The whole API on a temporary metadata database, closed when the current test ends. */
export function startApp({
	allowSignUp = false,
	demoMode = false,
	dataDir = newDataDir(),
	secret = newSecret(),
	publicUrl,
	secretBox = createSecretBox(randomBytes(32)),
	supportedEngines,
	createDriver,
}: {
	allowSignUp?: boolean;
	demoMode?: boolean;
	dataDir?: string;
	secret?: string;
	publicUrl?: string;
} & Partial<
	Pick<AppDeps, "secretBox" | "supportedEngines" | "createDriver">
> = {}) {
	const db = openDatabase(dataDir);
	onTestFinished(() => {
		db.$client.close();
	});
	return createApp({
		auth: createAuth(db, {
			secret,
			allowSignUp,
			demoMode,
			publicUrl,
			hasMcpGrant: createDrizzleGrants(db).hasGrant,
		}),
		db,
		secretBox,
		isSignUpOpen: () => isSignUpOpen(db, allowSignUp, demoMode),
		demoMode,
		supportedEngines,
		createDriver,
	});
}

export type App = ReturnType<typeof startApp>;

export function withTestDatabase<T>(
	dataDir: string,
	use: (db: MetadataDatabase) => T,
): T {
	const db = openDatabase(dataDir);
	try {
		return use(db);
	} finally {
		db.$client.close();
	}
}

export function readExecutions(dataDir: string) {
	return withTestDatabase(dataDir, (db) => db.select().from(execution).all());
}

const origin = "http://localhost";

export function send(
	app: App,
	method: string,
	path: string,
	body?: unknown,
	cookie = "",
) {
	return app.request(path, {
		method,
		headers: { "content-type": "application/json", origin, cookie },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

export function post(app: App, path: string, body: unknown, cookie = "") {
	return send(app, "POST", path, body, cookie);
}

export function credentials(name: string) {
	return {
		name,
		email: `${name}@example.com`,
		password: randomBytes(12).toString("hex"),
	};
}

export function signUp(app: App, user: ReturnType<typeof credentials>) {
	return post(app, "/api/auth/sign-up/email", user);
}

export function signIn(app: App, user: ReturnType<typeof credentials>) {
	return post(app, "/api/auth/sign-in/email", {
		email: user.email,
		password: user.password,
	});
}

export function cookieFrom(response: Response) {
	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0])
		.join("; ");
}
