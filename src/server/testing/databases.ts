import { readFile } from "node:fs/promises";
import { MSSQLServerContainer } from "@testcontainers/mssqlserver";
import { MySqlContainer } from "@testcontainers/mysql";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import sql from "mssql";
import mysql from "mysql2/promise";
import pg from "pg";
import type { StartedTestContainer } from "testcontainers";
import type {
	ServerConnectionSettings,
	ServerEngine,
} from "../target-databases/domain/port.ts";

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

/** Starts a throwaway container of the engine and loads the sample shop seed from dev/seed. */
export async function startSampleDatabase<E extends ServerEngine>(
	engine: E,
): Promise<SampleDatabase<E>> {
	const { container, settings } = await startContainer(engine);
	const config: ConnectionConfig<E> = { ...settings, engine, ssl: "disable" };
	try {
		await loadSeed(config);
	} catch (error) {
		await container.stop();
		throw error;
	}
	return {
		config,
		stop: async () => {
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
		case "mssql": {
			const container = await new MSSQLServerContainer(images.mssql)
				.acceptLicense()
				.start();
			return {
				container,
				settings: {
					host: container.getHost(),
					port: container.getPort(),
					// Created by the seed.
					database: "shop",
					user: container.getUsername(),
					password: container.getPassword(),
				},
			};
		}
	}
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

async function connect(config: ConnectionConfig): Promise<Session> {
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
				requestTimeout: 120_000,
				options: { encrypt: false, trustServerCertificate: true },
			}).connect();
			return {
				run: async (text) => (await pool.request().query<Row>(text)).recordset,
				close: () => pool.close(),
			};
		}
	}
}
