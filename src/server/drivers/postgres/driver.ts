import pg from "pg";
import type { DatabaseDriver, DriverFactory } from "../port.ts";
import { toDriverError } from "./errors.ts";
import { assembleStructure, readCatalog } from "./introspection.ts";

/** PostgreSQL adapter of the DatabaseDriver port, on a `pg` pool created on first use. */
export const createPostgresDriver: DriverFactory = (settings) => {
	let pool: pg.Pool | undefined;

	function connection(): pg.Pool {
		if (!pool) {
			pool = new pg.Pool({
				host: settings.host,
				port: settings.port,
				database: settings.database,
				user: settings.user,
				password: settings.password,
				max: 5,
				// Idle connections close after 30 s; the pool reopens them when needed.
				idleTimeoutMillis: 30_000,
				connectionTimeoutMillis: 10_000,
				application_name: "dbvision",
			});
			// An idle connection that breaks (server restart, network) emits here. Without a
			// listener Node exits; the next query on the pool reports the failure instead.
			pool.on("error", () => {});
		}
		return pool;
	}

	/** Runs `work` on one pooled connection. Only failures of the database become DriverErrors. */
	async function withClient<T>(
		work: (client: pg.PoolClient) => Promise<T>,
	): Promise<T> {
		let client: pg.PoolClient;
		try {
			client = await connection().connect();
		} catch (error) {
			throw toDriverError(error, "connection");
		}
		try {
			return await work(client);
		} catch (error) {
			throw toDriverError(error);
		} finally {
			client.release();
		}
	}

	const driver: DatabaseDriver = {
		introspect: async () => assembleStructure(await withClient(readCatalog)),
		test: () =>
			withClient(async (client) => {
				await client.query("SELECT 1");
			}),
		close: async () => {
			const closing = pool;
			pool = undefined;
			await closing?.end();
		},
	};
	return driver;
};
