import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
	GenericContainer,
	type StartedTestContainer,
	Wait,
} from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoFile = (name: string) =>
	fileURLToPath(new URL(`../../../${name}`, import.meta.url));

describe("demo PostgreSQL role", () => {
	let postgres: StartedTestContainer;
	let reader: pg.Pool;
	let readerOptions: pg.ClientConfig;

	beforeAll(async () => {
		const password = randomBytes(32).toString("base64url");
		postgres = await new GenericContainer("postgres:18.7")
			.withUser("999:999")
			.withDroppedCapabilities("ALL")
			.withExposedPorts(5432)
			.withEnvironment({
				POSTGRES_DB: "shop",
				POSTGRES_USER: "demo_owner",
				POSTGRES_PASSWORD: randomBytes(32).toString("base64url"),
				POSTGRES_INITDB_ARGS: "--auth=scram-sha-256",
				DEMO_POSTGRES_READER_PASSWORD: password,
			})
			.withCopyFilesToContainer([
				{
					source: repoFile("deploy/demo/init-postgres.sh"),
					target: "/docker-entrypoint-initdb.d/10-demo.sh",
					mode: 0o555,
				},
				...["postgres.conf", "reader.sql"].map((file) => ({
					source: repoFile(`deploy/demo/${file}`),
					target: `/demo-init/${file}`,
				})),
				{
					source: repoFile("dev/seed/postgres.sql"),
					target: "/demo-init/postgres.sql",
				},
			])
			.withCommand(["postgres", "-c", "config_file=/demo-init/postgres.conf"])
			// The port opens before the server accepts connections, and postgres.conf logs no
			// readiness line. Wait on the health check of deploy/demo/compose.yaml instead.
			.withHealthCheck({
				test: [
					"CMD-SHELL",
					`PGPASSWORD="$DEMO_POSTGRES_READER_PASSWORD" psql -wXqAt -h 127.0.0.1 -U dbvision_reader -d shop -c 'SELECT id FROM public.products LIMIT 1' >/dev/null 2>&1`,
				],
				interval: 1000,
				timeout: 3000,
				retries: 60,
			})
			.withWaitStrategy(Wait.forHealthCheck())
			.start();
		readerOptions = {
			host: postgres.getHost(),
			port: postgres.getMappedPort(5432),
			database: "shop",
			user: "dbvision_reader",
			password,
		};
		reader = new pg.Pool({ ...readerOptions, max: 1 });
	});

	afterAll(async () => {
		try {
			await reader?.end();
		} finally {
			await postgres?.stop();
		}
	});

	it("reads the shop but has no memberships, other databases or extra extensions", async () => {
		expect(
			(await reader.query("SELECT name FROM public.products WHERE id = 1"))
				.rows,
		).toEqual([{ name: "Product 1" }]);
		expect(
			(
				await reader.query(
					"SELECT order_id FROM public.order_totals WHERE order_id = 1",
				)
			).rows,
		).toEqual([{ order_id: 1 }]);
		expect(
			(await reader.query("SELECT extname FROM pg_extension")).rows,
		).toEqual([{ extname: "plpgsql" }]);
		expect(
			(
				await reader.query(
					"SELECT rolname FROM pg_roles WHERE rolname <> current_user AND pg_has_role(oid, 'MEMBER')",
				)
			).rows,
		).toEqual([]);
		expect(
			(
				await reader.query(
					"SELECT datname FROM pg_database WHERE has_database_privilege(oid, 'CONNECT')",
				)
			).rows,
		).toEqual([{ datname: "shop" }]);
	});

	it("denies writes and privileged operations even in a read-write session", async () => {
		const session = await reader.connect();
		try {
			await session.query("SET default_transaction_read_only = off");
			const denied = [
				["UPDATE public.products SET price = 0 WHERE false", "42501"],
				["INSERT INTO public.products SELECT * FROM public.products", "42501"],
				["DELETE FROM public.products WHERE false", "42501"],
				["TRUNCATE public.products", "42501"],
				["CREATE TABLE public.forbidden (id integer)", "42501"],
				["CREATE TEMP TABLE forbidden (id integer)", "42501"],
				["CREATE SCHEMA forbidden", "42501"],
				["CREATE EXTENSION pgcrypto", "42501"],
				["COPY (SELECT 1) TO PROGRAM 'false'", "42501"],
				["COPY public.products FROM PROGRAM 'true'", "42501"],
				["COPY public.products TO '/tmp/products'", "42501"],
				["SELECT pg_read_file('PG_VERSION')", "42501"],
				["SELECT lo_import('PG_VERSION')", "42501"],
				// Large objects and logical messages need no table privilege and write to disk.
				["SELECT lo_from_bytea(0, '\\x00')", "42501"],
				["SELECT lo_creat(-1)", "42501"],
				["SELECT lo_create(0)", "42501"],
				["SELECT pg_logical_emit_message(false, 'demo', 'text')", "42501"],
				[
					"SELECT pg_logical_emit_message(false, 'demo', '\\x00'::bytea)",
					"42501",
				],
				// Every visitor is this role, so signalling its backends reaches other visitors.
				["SELECT pg_cancel_backend(pg_backend_pid())", "42501"],
				["SELECT pg_terminate_backend(pg_backend_pid())", "42501"],
				["SELECT dblink('', 'SELECT 1')", "42883"],
				["SET ROLE demo_owner", "42501"],
				["SET SESSION AUTHORIZATION demo_owner", "42501"],
				["SET temp_file_limit = -1", "42501"],
				["ALTER ROLE dbvision_reader CONNECTION LIMIT 50", "42501"],
				["ALTER ROLE dbvision_reader SUPERUSER", "42501"],
			];
			for (const [statement, code] of denied) {
				if (!statement) throw new Error("Missing test statement");
				await expect(session.query(statement), statement).rejects.toMatchObject(
					{ code },
				);
			}
		} finally {
			// Throw away the session whose default was changed above.
			session.release(true);
		}
	});

	it("keeps its own password and settings in the transaction DBVision opens", async () => {
		// PostgreSQL lets any role change its own password and its own defaults for the
		// settings a session may set. Only the read-only transaction stops that, so this
		// follows the Postgres adapter: BEGIN READ ONLY, a savepoint, one visitor statement.
		const session = await reader.connect();
		try {
			await session.query("BEGIN READ ONLY");
			await session.query("SAVEPOINT dbvision_cursor");
			const denied = [
				["ALTER ROLE dbvision_reader PASSWORD NULL", "25006"],
				["ALTER ROLE dbvision_reader SET statement_timeout = 0", "25006"],
				[
					"ALTER ROLE dbvision_reader IN DATABASE shop SET default_transaction_read_only = off",
					"25006",
				],
				["SET TRANSACTION READ WRITE", "25001"],
				["SELECT set_config('transaction_read_only', 'off', true)", "25001"],
				["DO $$ BEGIN COMMIT; END $$", "2D000"],
			];
			for (const [statement, code] of denied) {
				if (!statement) throw new Error("Missing test statement");
				await expect(session.query(statement), statement).rejects.toMatchObject(
					{ code },
				);
				await session.query("ROLLBACK TO SAVEPOINT dbvision_cursor");
			}
		} finally {
			session.release(true);
		}
		// A new connection still authenticates and still gets the role defaults.
		expect(
			(await reader.query("SELECT current_setting('statement_timeout') AS t"))
				.rows,
		).toEqual([{ t: "2s" }]);
	});

	it("hides the running statement of another visitor", async () => {
		const other = new pg.Client(readerOptions);
		await other.connect();
		const running = other.query("SELECT pg_sleep(1) /* typed by a visitor */");
		try {
			const others = () =>
				reader.query(
					"SELECT state, query FROM pg_stat_activity WHERE usename = current_user AND pid <> pg_backend_pid()",
				);
			await expect.poll(async () => (await others()).rowCount).toBe(1);
			expect((await others()).rows).toEqual([{ state: "disabled", query: "" }]);
		} finally {
			await running.catch(() => {});
			await other.end();
		}
	});

	it("limits reader connections and cancels a slow statement", async () => {
		const settings = await reader.query(`
			SELECT current_setting('default_transaction_read_only') AS read_only,
			  current_setting('statement_timeout') AS statement_timeout,
			  current_setting('transaction_timeout') AS transaction_timeout,
			  current_setting('work_mem') AS work_mem,
			  current_setting('temp_file_limit') AS temp_file_limit,
			  current_setting('max_connections') AS max_connections,
			  current_setting('max_prepared_transactions') AS max_prepared_transactions,
			  rolconnlimit
			FROM pg_roles WHERE rolname = current_user
		`);
		expect(settings.rows).toEqual([
			{
				read_only: "on",
				statement_timeout: "2s",
				transaction_timeout: "2s",
				work_mem: "1MB",
				temp_file_limit: "16MB",
				max_connections: "12",
				max_prepared_transactions: "0",
				rolconnlimit: 5,
			},
		]);

		const session = await reader.connect();
		try {
			// Let only the statement timer fire so the SQLSTATE identifies the expected limit.
			await session.query("SET transaction_timeout = 0");
			await expect(session.query("SELECT pg_sleep(3)")).rejects.toMatchObject({
				code: "57014",
				message: expect.stringContaining("statement timeout"),
			});
		} finally {
			session.release(true);
		}
	});
});
