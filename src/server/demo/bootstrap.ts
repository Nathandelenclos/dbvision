import { randomBytes, randomUUID } from "node:crypto";
import { linkSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createAuth } from "../auth/auth.ts";
import { createConnection } from "../connections/application/commands/create-connection.ts";
import { createDrizzleConnectionRepository } from "../connections/infrastructure/drizzle-connection-repository.ts";
import { loadMasterKeys } from "../crypto/master-key.ts";
import { createSecretBox } from "../crypto/secret-box.ts";
import { openDatabaseForStartup } from "../db/index.ts";
import { session } from "../db/schema.ts";
import { everyFeature } from "./application/index.ts";

type Credential =
	| "DBVISION_MASTER_KEY"
	| "DEMO_VISITOR_EMAIL"
	| "DEMO_VISITOR_PASSWORD"
	| "DEMO_POSTGRES_READER_PASSWORD";

function requireCredential(
	env: Partial<Record<Credential, string>>,
	name: Credential,
) {
	const value = env[name];
	if (!value?.trim()) throw new Error(`${name} must be set.`);
	return value;
}

export async function bootstrapDemo(
	dataDir: string,
	env: Partial<Record<Credential, string>>,
): Promise<void> {
	const masterKey = requireCredential(env, "DBVISION_MASTER_KEY");
	const email = requireCredential(env, "DEMO_VISITOR_EMAIL");
	const visitorPassword = requireCredential(env, "DEMO_VISITOR_PASSWORD");
	const readerPassword = requireCredential(
		env,
		"DEMO_POSTGRES_READER_PASSWORD",
	);
	const { current } = loadMasterKeys(dataDir, {
		DBVISION_MASTER_KEY: masterKey,
	});
	const workDir = mkdtempSync(join(dataDir, ".seed-"));
	try {
		const db = await openDatabaseForStartup(workDir);
		try {
			// This local call has no HTTP listener. The temporary auth secret and session are discarded.
			const auth = createAuth(db, {
				secret: randomBytes(32).toString("base64url"),
				allowSignUp: false,
				disableLogging: true,
				hasMcpGrant: () => false,
			});
			const { user } = await auth.api.signUpEmail({
				body: { email, password: visitorPassword, name: "Visitor" },
			});
			db.delete(session).run();
			await createConnection(
				{
					repository: createDrizzleConnectionRepository(
						db,
						createSecretBox(current),
					),
					supportedEngines: () => ["postgres"],
					createId: randomUUID,
					drivers: { evict() {} },
					requireFeature: everyFeature,
				},
				{
					userId: user.id,
					name: "Sample shop",
					engine: "postgres",
					host: "postgres",
					port: 5432,
					database: "shop",
					user: "dbvision_reader",
					ssl: "disable",
					password: readerPassword,
				},
			);
			// Leaving WAL mode checkpoints the file before it is published on its own.
			if (
				db.$client.pragma("journal_mode = DELETE", { simple: true }) !==
				"delete"
			)
				throw new Error("Could not checkpoint the demo seed.");
		} finally {
			db.$client.close();
		}
		// Publish atomically and fail if this volume already holds a seed.
		linkSync(join(workDir, "dbvision.db"), join(dataDir, "dbvision.db"));
	} finally {
		rmSync(workDir, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	try {
		const dataDir = process.env.DBVISION_DATA_DIR;
		if (!dataDir) throw new Error("DBVISION_DATA_DIR must be set.");
		await bootstrapDemo(dataDir, process.env);
		console.log("Demo seed created.");
	} catch {
		console.error(
			"Could not create the demo seed. Check the credentials and use a new writable seed volume.",
		);
		process.exitCode = 1;
	}
}
