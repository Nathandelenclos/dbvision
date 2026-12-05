import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { MSSQLServerContainer } from "@testcontainers/mssqlserver";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import sql from "mssql";
import mysql from "mysql2/promise";
import pg from "pg";
import type { StartedTestContainer } from "testcontainers";
import { Wait } from "testcontainers";
import type {
	ServerConnectionSettings,
	ServerEngine,
} from "../target-databases/domain/port.ts";
import { reportMssqlContainer, startWithRetries } from "./mssql-diagnostics.ts";

export const engines: readonly ServerEngine[] = ["postgres", "mysql", "mssql"];

export type ConnectionConfig<E extends ServerEngine = ServerEngine> =
	ServerConnectionSettings<E> & { readonly password: string };

export interface SampleDatabase<E extends ServerEngine = ServerEngine> {
	config: ConnectionConfig<E>;
	stop(): Promise<void>;
}

export type Row = Record<string, unknown>;

/** One connection; `run` returns the rows of a single SELECT and nothing useful for a script. */
interface Session {
	run(text: string): Promise<Row[]>;
	close(): Promise<void>;
}

// Same images as compose.yaml.
const images: Record<ServerEngine, string> = {
	postgres: "postgres:18.7",
	mysql: "mysql:8.4.13",
	mssql: "mcr.microsoft.com/mssql/server:2025-CU11-ubuntu-24.04",
};

const mssqlReadinessTimeoutMs = 120_000;
const mssqlReadinessRetryIntervalMs = 1_000;
const mssqlStartAttempts = 3;

/** Starts a throwaway container of the engine and loads the sample shop seed from dev/seed. */
export async function startSampleDatabase<E extends ServerEngine>(
	engine: E,
): Promise<SampleDatabase<E>> {
	const { container, settings } = await startContainer(engine);
	const config: ConnectionConfig<E> = { ...settings, engine, ssl: "disable" };
	try {
		await loadSeed(config);
	} catch (error) {
		if (engine === "mssql") {
			await reportMssqlContainer(container.getId(), config.password);
		}
		await container.stop();
		throw error;
	}
	return {
		config,
		stop: async () => {
			if (engine === "mssql") {
				await reportMssqlContainer(container.getId(), config.password, true);
			}
			await container.stop();
		},
	};
}

/** Runs one SELECT on its own connection and returns its rows. */
export async function query(
	config: ConnectionConfig,
	text: string,
): Promise<Row[]> {
	const session = await connect(config);
	try {
		return await session.run(text);
	} finally {
		await session.close();
	}
}

async function startContainer(engine: ServerEngine): Promise<{
	container: StartedTestContainer;
	settings: Omit<ConnectionConfig, "engine" | "ssl">;
}> {
	switch (engine) {
		case "postgres": {
			const container = await new PostgreSqlContainer(images.postgres).start();
			return {
				container,
				settings: {
					host: container.getHost(),
					port: container.getPort(),
					database: container.getDatabase(),
					user: container.getUsername(),
					password: container.getPassword(),
				},
			};
		}
		case "mysql": {
			const container = await new MySqlContainer(images.mysql).start();
			return {
				container,
				settings: {
					host: container.getHost(),
					port: container.getPort(),
					database: container.getDatabase(),
					user: container.getUsername(),
					password: container.getUserPassword(),
				},
			};
		}
		case "mssql":
			return startMssqlContainer();
	}
}

/**
 * sqlservr sometimes crashes during startup on the CI runners, before it accepts logins
 * (DBV-52). Each crash is reported, then a new container replaces the dead one.
 */
function startMssqlContainer(): ReturnType<typeof startContainer> {
	return startWithRetries(mssqlStartAttempts, async (markCrashed) => {
		const password = `Aa1!${randomBytes(24).toString("base64url")}`;
		const portWait = Wait.forListeningPorts();
		const waitForPorts = portWait.waitUntilReady.bind(portWait);
		portWait.waitUntilReady = async (container, ports) => {
			try {
				await waitForPorts(container, ports);
			} catch (error) {
				// Testcontainers removes the container after the wait strategy throws.
				if (await reportMssqlContainer(container.id, password)) markCrashed();
				throw error;
			}
		};
		const container = await new MSSQLServerContainer(images.mssql)
			.acceptLicense()
			.withPassword(password)
			// The sample and adapter suites can share a runner.
			.withEnvironment({ MSSQL_MEMORY_LIMIT_MB: "3072" })
			.withStartupTimeout(mssqlReadinessTimeoutMs)
			.withWaitStrategy(portWait)
			.start();
		const settings = {
			host: container.getHost(),
			port: container.getPort(),
			// Created by the seed.
			database: "shop",
			user: container.getUsername(),
			password: container.getPassword(),
		};
		try {
			await waitForMssqlReadiness({
				...settings,
				database: "master",
				engine: "mssql",
				ssl: "disable",
			});
			return { container, settings };
		} catch (error) {
			if (await reportMssqlContainer(container.getId(), password))
				markCrashed();
			await container.stop();
			throw error;
		}
	});
}

async function waitForMssqlReadiness(
	config: ConnectionConfig<"mssql">,
): Promise<void> {
	const deadline = Date.now() + mssqlReadinessTimeoutMs;
	while (Date.now() < deadline) {
		let session: Session | undefined;
		try {
			const timeoutMs = Math.min(5_000, deadline - Date.now());
			session = await connect(config, timeoutMs);
			await session.run("SELECT 1");
			return;
		} catch {
			// Retry while SQL Server is still starting.
		} finally {
			await session?.close();
		}

		await new Promise((resolve) =>
			setTimeout(
				resolve,
				Math.min(mssqlReadinessRetryIntervalMs, deadline - Date.now()),
			),
		);
	}
	throw new Error(
		`SQL Server did not accept logins within ${mssqlReadinessTimeoutMs / 1_000} seconds`,
	);
}

async function loadSeed(config: ConnectionConfig): Promise<void> {
	const seed = await readFile(
		new URL(`../../../dev/seed/${config.engine}.sql`, import.meta.url),
		"utf8",
	);
	// The SQL Server seed creates its database, so it starts from master. Its
	// batches run in order on one connection, so `USE shop` applies to the next ones.
	const isMssql = config.engine === "mssql";
	const session = await connect(
		isMssql ? { ...config, database: "master" } : config,
	);
	try {
		for (const batch of isMssql ? splitBatches(seed) : [seed]) {
			await session.run(batch);
		}
	} finally {
		await session.close();
	}
}

/** Splits a sqlcmd script on its `GO` lines, which only sqlcmd understands. */
export function splitBatches(script: string): string[] {
	return script
		.split(/^\s*GO\s*$/im)
		.map((batch) => batch.trim())
		.filter((batch) => batch !== "");
}

async function connect(
	config: ConnectionConfig,
	timeoutMs?: number,
): Promise<Session> {
	const { host, port, database, user, password } = config;
	switch (config.engine) {
		case "postgres": {
			const client = new pg.Client({
				host,
				port,
				database,
				user,
				password,
				ssl: false,
			});
			await client.connect();
			return {
				run: async (text) => (await client.query<Row>(text)).rows,
				close: () => client.end(),
			};
		}
		case "mysql": {
			const connection = await mysql.createConnection({
				host,
				port,
				database,
				user,
				password,
				multipleStatements: true,
				// Throwaway local container without TLS: the network path is trusted.
				allowPublicKeyRetrieval: true,
			});
			return {
				run: async (text) => {
					const [rows] = await connection.query(text);
					return rows as Row[];
				},
				close: () => connection.end(),
			};
		}
		case "mssql": {
			const pool = await new sql.ConnectionPool({
				server: host,
				port,
				database,
				user,
				password,
				// One connection, so that `USE` carries over to the next batches.
				pool: { max: 1 },
				...(timeoutMs === undefined ? {} : { connectionTimeout: timeoutMs }),
				requestTimeout: timeoutMs ?? 120_000,
				options: { encrypt: false, trustServerCertificate: true },
			}).connect();
			return {
				run: async (text) => (await pool.request().query<Row>(text)).recordset,
				close: () => pool.close(),
			};
		}
	}
}
