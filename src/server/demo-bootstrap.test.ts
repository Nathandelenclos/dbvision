import { randomBytes } from "node:crypto";
import { copyFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { expect, it } from "vitest";
import { countAccounts, hasEmailPasswordAccount } from "./auth/auth.ts";
import { createDrizzleConnectionTargets } from "./connections/infrastructure/drizzle-connection-views.ts";
import { createSecretBox } from "./crypto/secret-box.ts";
import { openDatabase } from "./db/index.ts";
import * as schema from "./db/schema.ts";
import { demoStartupProblem } from "./demo/application/index.ts";
import { bootstrapDemo } from "./demo-bootstrap.ts";
import { newDataDir, newSecret, startApp } from "./testing/app.ts";

const email = "visitor@example.test";

function credentials() {
	return {
		DBVISION_MASTER_KEY: randomBytes(32).toString("base64"),
		DEMO_VISITOR_EMAIL: email,
		DEMO_VISITOR_PASSWORD: newSecret(),
		DEMO_POSTGRES_READER_PASSWORD: newSecret(),
	};
}

it("publishes only the credential and encrypted connection accepted by demo startup", async () => {
	const dir = newDataDir();
	const env = credentials();
	const seed = join(dir, "dbvision.db");
	await bootstrapDemo(dir, env);

	expect(readdirSync(dir)).toEqual(["dbvision.db"]);
	expect(statSync(seed).mode & 0o777).toBe(0o600);
	const db = openDatabase(dir);
	try {
		expect(
			demoStartupProblem(
				{
					accounts: await countAccounts(db),
					hasEmailPasswordAccount: hasEmailPasswordAccount(db),
					connections: createDrizzleConnectionTargets(db)(),
				},
				false,
			),
		).toBeUndefined();
		for (const table of Object.values(schema)) {
			if (!is(table, SQLiteTable)) continue;
			const expected = [schema.user, schema.account, schema.connection].some(
				(seeded) => seeded === table,
			);
			expect(await db.$count(table)).toBe(expected ? 1 : 0);
		}
		const connection = db.select().from(schema.connection).get();
		const account = db.select().from(schema.account).get();
		expect(connection?.userId).toBe(account?.userId);
		const box = createSecretBox(Buffer.from(env.DBVISION_MASTER_KEY, "base64"));
		if (!connection?.password)
			throw new Error("Missing sealed reader credential");
		expect(
			box.open(connection.password) === env.DEMO_POSTGRES_READER_PASSWORD,
		).toBe(true);
	} finally {
		db.$client.close();
	}

	const before = statSync(seed);
	await expect(bootstrapDemo(dir, env)).rejects.toMatchObject({
		code: "EEXIST",
	});
	expect(statSync(seed).ino).toBe(before.ino);
	expect(readdirSync(dir)).toEqual(["dbvision.db"]);
});

it("signs both visitors out when live metadata is replaced by the seed", async () => {
	const seedDir = newDataDir();
	const env = credentials();
	await bootstrapDemo(seedDir, env);
	const secret = newSecret();
	const startFromSeed = () => {
		const dataDir = newDataDir();
		copyFileSync(join(seedDir, "dbvision.db"), join(dataDir, "dbvision.db"));
		return startApp({ dataDir, demoMode: true, secret });
	};

	const before = startFromSeed();
	const cookies: string[] = [];
	for (const _ of [1, 2]) {
		const response = await before.request("/api/auth/sign-in/email", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ email, password: env.DEMO_VISITOR_PASSWORD }),
		});
		expect(response.status).toBe(200);
		cookies.push(
			response.headers
				.getSetCookie()
				.map((cookie) => cookie.split(";")[0])
				.join("; "),
		);
	}
	expect(new Set(cookies).size).toBe(2);
	const after = startFromSeed();
	for (const cookie of cookies) {
		const active = await before.request("/api/auth/get-session", {
			headers: { cookie },
		});
		expect(await active.json()).toMatchObject({ user: { email } });
		const expired = await after.request("/api/auth/get-session", {
			headers: { cookie },
		});
		expect(await expired.json()).toBeNull();
	}
});

it("leaves no seed or staging directory if bootstrap fails", async () => {
	const dir = newDataDir();
	const env = credentials();
	await expect(
		bootstrapDemo(dir, { ...env, DEMO_VISITOR_PASSWORD: "" }),
	).rejects.toThrow("DEMO_VISITOR_PASSWORD");
	await expect(
		bootstrapDemo(dir, { ...env, DBVISION_MASTER_KEY: newSecret() }),
	).rejects.toThrow("DBVISION_MASTER_KEY");
	expect(readdirSync(dir)).toEqual([]);
});
