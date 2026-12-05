import { MySqlContainer } from "@testcontainers/mysql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	type SampleDatabase,
	startSampleDatabase,
} from "../../../testing/databases.ts";
import { describeDriverContract } from "../../../testing/driver-contract.ts";
import type { DatabaseDriver } from "../../domain/port.ts";
import { createMysqlDriver } from "./driver.ts";

describeDriverContract("mysql", createMysqlDriver, "SELECT SLEEP(2)");

it.each([
	{ privilege: "FILE", scope: "*.*", refused: "FILE" },
	{ privilege: "INSERT", scope: "`mysql`.*", refused: "INSERT" },
	{ privilege: "INSERT", scope: "`mysq_`.*", refused: "INSERT" },
	{ privilege: "UPDATE", scope: "`performance_schema`.*", refused: "UPDATE" },
	{ privilege: "UPDATE (`user`)", scope: "`mysql`.`user`", refused: "UPDATE" },
])(
	"refuses $privilege on $scope, including via roles",
	async ({ privilege, scope, refused }) => {
		const container = await new MySqlContainer("mysql:8.4.13")
			.withUsername("dbvision_reader")
			.start();
		try {
			const expectGrantRefused = async () => {
				const driver = createMysqlDriver({
					engine: "mysql",
					host: container.getHost(),
					port: container.getPort(),
					database: container.getDatabase(),
					user: container.getUsername(),
					password: container.getUserPassword(),
					ssl: "require",
				});
				const refusal = {
					code: "permission",
					message: expect.stringContaining(refused),
				};
				try {
					await expect(driver.test()).rejects.toMatchObject(refusal);
					await expect(
						driver.execute("SELECT 1", { maxRows: 1, timeoutMs: 1_000 }),
					).rejects.toMatchObject(refusal);
				} finally {
					await driver.close();
				}
			};

			await container.executeQuery(
				`GRANT ${privilege} ON ${scope} TO 'dbvision_reader'@'%'`,
				[],
				true,
			);
			await expectGrantRefused();
			await container.executeQuery(
				`
			REVOKE ${privilege} ON ${scope} FROM 'dbvision_reader'@'%';
			CREATE ROLE 'dbvision_unsafe', 'dbvision_default';
			GRANT ${privilege} ON ${scope} TO 'dbvision_unsafe';
			GRANT 'dbvision_unsafe' TO 'dbvision_default';
			GRANT 'dbvision_default' TO 'dbvision_reader'@'%';
			SET DEFAULT ROLE 'dbvision_default' TO 'dbvision_reader'@'%'
		`,
				[],
				true,
			);
			await expectGrantRefused();
			await container.executeQuery(
				`
			REVOKE 'dbvision_default' FROM 'dbvision_reader'@'%';
			SET GLOBAL mandatory_roles = 'dbvision_default'
		`,
				[],
				true,
			);
			await expectGrantRefused();
		} finally {
			await container.stop();
		}
	},
);

it("accepts SELECT on the system schemas", async () => {
	const container = await new MySqlContainer("mysql:8.4.13")
		.withUsername("dbvision_reader")
		.start();
	try {
		await container.executeQuery(
			`
			GRANT SELECT ON \`mysql\`.* TO 'dbvision_reader'@'%';
			GRANT SELECT ON \`sys\`.* TO 'dbvision_reader'@'%';
			GRANT SELECT ON \`performance_schema\`.* TO 'dbvision_reader'@'%';
			GRANT SELECT (\`user\`) ON \`mysql\`.\`user\` TO 'dbvision_reader'@'%'
		`,
			[],
			true,
		);
		const driver = createMysqlDriver({
			engine: "mysql",
			host: container.getHost(),
			port: container.getPort(),
			database: container.getDatabase(),
			user: container.getUsername(),
			password: container.getUserPassword(),
			ssl: "require",
		});
		try {
			await expect(driver.test()).resolves.toBeUndefined();
		} finally {
			await driver.close();
		}
	} finally {
		await container.stop();
	}
});

describe("MySQL read-only DDL", () => {
	const limits = { maxRows: 100, timeoutMs: 10_000 };
	let database: SampleDatabase<"mysql">;
	let driver: DatabaseDriver;

	beforeAll(async () => {
		database = await startSampleDatabase("mysql");
		driver = createMysqlDriver(database.config);
	});

	afterAll(async () => {
		await driver?.close();
		await database?.stop();
	});

	it.each(["CREATE TABLE unexpected_table (id INT)", "DROP TABLE categories"])(
		"refuses %s and preserves the schema",
		async (sql) => {
			await expect(driver.execute(sql, limits)).rejects.toMatchObject({
				code: "read-only",
			});
			const tables = (await driver.introspect()).schemas.flatMap((schema) =>
				schema.tables.map((table) => table.name),
			);
			expect(tables).toContain("categories");
			expect(tables).not.toContain("unexpected_table");
		},
	);
});
