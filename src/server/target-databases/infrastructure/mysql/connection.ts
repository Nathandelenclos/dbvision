import { isIP } from "node:net";
import mysql, {
	type Pool,
	type PoolConnection,
	type PoolOptions,
	type SslOptions,
} from "mysql2";
import { DriverError } from "../../domain/errors.ts";
import type { ServerConnectionSettings, SslMode } from "../../domain/port.ts";
import { toDriverError } from "./errors.ts";
import { assertReadOnlyGrants } from "./grants.ts";

const sslOptions: Record<SslMode, SslOptions | undefined> = {
	disable: undefined,
	require: { rejectUnauthorized: false },
	"verify-full": { verifyIdentity: true },
};

export function poolOptions(
	settings: ServerConnectionSettings<"mysql">,
): PoolOptions {
	const { host, port, user, password, database, ssl } = settings;
	if (ssl === "verify-full" && isIP(host)) {
		// mysql2 omits the TLS identity for IP literals when it upgrades its socket.
		throw new DriverError(
			"connection",
			"MySQL verify-full requires a DNS hostname",
		);
	}
	return {
		host,
		port,
		user,
		password: password ?? "",
		database,
		ssl: ssl === "disable" ? undefined : { ...sslOptions[ssl] },
		multipleStatements: false,
		connectionLimit: 5,
		// mysql2 starts its idle reaper only when maxIdle is below connectionLimit.
		maxIdle: 4,
		idleTimeout: 30_000,
		connectTimeout: 10_000,
		supportBigNumbers: true,
		bigNumberStrings: true,
		dateStrings: true,
		jsonStrings: true,
	};
}

export function createMysqlConnections(
	settings: ServerConnectionSettings<"mysql">,
) {
	let pool: Pool | undefined;

	async function withClient<T>(
		work: (client: PoolConnection) => Promise<T>,
		discard = false,
	): Promise<T> {
		pool ??= mysql.createPool(poolOptions(settings));
		const active = pool;
		const client = await new Promise<PoolConnection>((resolve, reject) => {
			active.getConnection((error, client) => {
				if (error) reject(toDriverError(error, "connection"));
				else resolve(client);
			});
		});
		try {
			const session = client.promise();
			await assertReadOnlyGrants(session);
			await session.query("SET SESSION TRANSACTION READ ONLY");
			const value = await work(client);
			if (discard) client.destroy();
			else client.release();
			return value;
		} catch (error) {
			client.destroy();
			if (
				error instanceof Error &&
				!(error instanceof DriverError) &&
				"code" in error
			) {
				throw toDriverError(error);
			}
			throw error;
		}
	}

	return {
		withClient,
		async close() {
			const closing = pool;
			pool = undefined;
			await closing?.promise().end();
		},
	};
}
