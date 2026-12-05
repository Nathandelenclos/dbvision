import type { PoolConnection } from "mysql2/promise";
import { expect, it, vi } from "vitest";
import { assertReadOnlyGrants } from "./grants.ts";

function session(
	grants: string[],
	activateAllRoles = "OFF",
	partialRevokes?: "ON" | "OFF",
) {
	const query = vi.fn().mockResolvedValue(undefined);
	const settings = [
		{ Variable_name: "activate_all_roles_on_login", Value: activateAllRoles },
	];
	if (partialRevokes)
		settings.push({ Variable_name: "partial_revokes", Value: partialRevokes });
	query
		.mockResolvedValueOnce([settings])
		.mockResolvedValueOnce(undefined)
		.mockResolvedValueOnce([grants.map((grant) => [grant])]);
	return { client: { query } as unknown as PoolConnection, query };
}

it.each([
	"FILE",
	"SUPER",
	"SYSTEM_VARIABLES_ADMIN",
	"BINLOG_ADMIN",
	"CONNECTION_ADMIN",
	"ALL PRIVILEGES",
])("refuses global %s", async (privilege) => {
	const { client } = session([
		"GRANT USAGE ON *.* TO `reader`@`%`",
		`GRANT ${privilege} ON *.* TO \`reader\`@\`%\``,
	]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		code: "permission",
		message: `Connect to MySQL with an account without the global ${privilege} privilege`,
	});
});

it("names the first refused privilege of a dynamic privilege line", async () => {
	const { client } = session([
		"GRANT SELECT ON *.* TO `reader`@`%`",
		"GRANT CONNECTION_ADMIN,SYSTEM_VARIABLES_ADMIN ON *.* TO `reader`@`%`",
	]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		message:
			"Connect to MySQL with an account without the global CONNECTION_ADMIN privilege",
	});
});

it("refuses global grant delegation", async () => {
	const { client } = session([
		"GRANT SELECT ON *.* TO `reader`@`%` WITH GRANT OPTION",
	]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		code: "permission",
		message: expect.stringContaining("GRANT OPTION"),
	});
});

it.each([
	"INSERT",
	"UPDATE",
	"DELETE",
	"CREATE",
	"DROP",
	"ALTER",
	"INDEX",
	"REFERENCES",
	"CREATE TEMPORARY TABLES",
	"CREATE VIEW",
	"TRIGGER",
	"EVENT",
	"LOCK TABLES",
	"CREATE ROUTINE",
	"ALTER ROUTINE",
	"EXECUTE",
	"ALL PRIVILEGES",
])("refuses %s on the mysql schema", async (privilege) => {
	const { client } = session([
		"GRANT USAGE ON *.* TO `reader`@`%`",
		`GRANT ${privilege} ON \`mysql\`.* TO \`reader\`@\`%\``,
	]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		code: "permission",
		message: `Connect to MySQL with an account without the ${privilege} privilege on the mysql schema`,
	});
});

it.each([
	["UPDATE ON mysql.user", "UPDATE", "mysql"],
	['DELETE ON "mysql"."user"', "DELETE", "mysql"],
	["SELECT, UPDATE (`locked`, `x) ON y`) ON `mysql`.`user`", "UPDATE", "mysql"],
	["EXECUTE ON PROCEDURE `mysql`.`refresh`", "EXECUTE", "mysql"],
	["ALTER ROUTINE ON FUNCTION `mysql`.`routine`", "ALTER ROUTINE", "mysql"],
	["INSERT ON `m%ql`.*", "INSERT", "mysql"],
	["INSERT ON `mysq_`.*", "INSERT", "mysql"],
	["INSERT ON `%`.*", "INSERT", "mysql"],
	["UPDATE ON `sys`.`sys_config`", "UPDATE", "sys"],
	[
		"UPDATE ON `performance_schema`.`setup_consumers`",
		"UPDATE",
		"performance_schema",
	],
	["UPDATE ON `performance\\_schema`.*", "UPDATE", "performance_schema"],
])(
	"refuses effective grants matching a system schema: %s",
	async (grant, privilege, schema) => {
		const { client } = session([
			"GRANT USAGE ON *.* TO `reader`@`%`",
			`GRANT ${grant} TO \`reader\`@\`%\``,
			"GRANT `system_writer`@`%` TO `reader`@`%`",
		]);
		await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
			code: "permission",
			message: `Connect to MySQL with an account without the ${privilege} privilege on the ${schema} schema`,
		});
	},
);

it("refuses grant delegation on a system schema", async () => {
	const { client } = session([
		"GRANT USAGE ON *.* TO `reader`@`%`",
		"GRANT SELECT ON `mysql`.* TO `reader`@`%` WITH GRANT OPTION",
	]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		code: "permission",
		message:
			"Connect to MySQL with an account without the GRANT OPTION privilege on the mysql schema",
	});
});

it("allows system schema reads and writes scoped to unrelated schemas", async () => {
	const { client } = session([
		"GRANT USAGE ON *.* TO `reader`@`%`",
		"GRANT SELECT, SHOW VIEW ON `mysql`.* TO `reader`@`%`",
		"GRANT SELECT (`user`) ON `mysql`.`user` TO `reader`@`%`",
		"GRANT INSERT ON `mysql\\_x`.* TO `reader`@`%`",
		"GRANT INSERT ON `my\\%`.* TO `reader`@`%`",
		"GRANT INSERT ON `mysq\\_`.* TO `reader`@`%`",
		"GRANT INSERT ON `mysq_`.`shop` TO `reader`@`%`",
		"GRANT INSERT ON `performanceXschema`.`shop` TO `reader`@`%`",
		"GRANT CREATE ON `mysql``archive`.* TO `reader`@`%`",
		"GRANT INSERT ON `shop.mysql`.* TO `reader`@`%`",
	]);
	await expect(assertReadOnlyGrants(client)).resolves.toBeUndefined();
});

// Strings captured from SHOW GRANTS on mysql:8.4.13 after SET ROLE ALL, with the
// role chain r2 -> r1 granted to the account (r1 holds SELECT ON sys.*).
it("accepts the real SHOW GRANTS output of a read-only account with chained roles", async () => {
	const { client } = session([
		"GRANT USAGE ON *.* TO `u1`@`%`",
		"GRANT SELECT ON `sys`.* TO `u1`@`%`",
		"GRANT SELECT, SHOW VIEW ON `mysql`.`db` TO `u1`@`%`",
		"GRANT SELECT (`host`, `user`) ON `mysql`.`user` TO `u1`@`%`",
		"GRANT `r2`@`%` TO `u1`@`%`",
	]);
	await expect(assertReadOnlyGrants(client)).resolves.toBeUndefined();
});

it.each([
	[
		"GRANT SELECT, INSERT ON `mysql`.`db` TO `u1`@`%`",
		"the INSERT privilege on the mysql schema",
	],
	[
		"GRANT SELECT (`host`, `user`), UPDATE (`host`, `user`) ON `mysql`.`user` TO `u1`@`%`",
		"the UPDATE privilege on the mysql schema",
	],
	[
		'GRANT SELECT ("host", "user"), UPDATE ("host", "user") ON "mysql"."user" TO "u1"@"%"',
		"the UPDATE privilege on the mysql schema",
	],
	[
		"GRANT EXECUTE ON PROCEDURE `sys`.`ps_setup_reset_to_default` TO `u1`@`%`",
		"the EXECUTE privilege on the sys schema",
	],
	[
		"GRANT UPDATE ON `performance\\_schema`.* TO `u1`@`%`",
		"the UPDATE privilege on the performance_schema schema",
	],
	[
		"GRANT INSERT ON `m%`.* TO `u1`@`%`",
		"the INSERT privilege on the mysql schema",
	],
	["GRANT PROXY ON `root`@`localhost` TO `u1`@`%`", "the PROXY privilege"],
	[
		"GRANT SELECT, FUTURE_PRIVILEGE2 ON `shop`.* TO `u1`@`%`",
		"grants DBVision cannot verify as read-only",
	],
])("refuses the real SHOW GRANTS line %s", async (grant, refusal) => {
	const { client } = session(["GRANT USAGE ON *.* TO `u1`@`%`", grant]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		code: "permission",
		message: `Connect to MySQL with an account without ${refusal}`,
	});
});

it("treats schema grant patterns as literal names when partial revokes are enabled", async () => {
	const { client } = session(
		[
			"GRANT USAGE ON *.* TO `reader`@`%`",
			"GRANT INSERT ON `mysq_`.* TO `reader`@`%`",
		],
		"OFF",
		"ON",
	);
	await expect(assertReadOnlyGrants(client)).resolves.toBeUndefined();
});

it("matches system schema names literally when partial revokes are enabled", async () => {
	const { client } = session(
		[
			"GRANT USAGE ON *.* TO `reader`@`%`",
			"GRANT UPDATE ON `performance_schema`.* TO `reader`@`%`",
			"REVOKE INSERT ON `mysql`.* FROM `reader`@`%`",
		],
		"OFF",
		"ON",
	);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		message:
			"Connect to MySQL with an account without the UPDATE privilege on the performance_schema schema",
	});
});

it("inspects all granted roles then restores the default session roles", async () => {
	const { client, query } = session([
		"GRANT SELECT, SHOW VIEW ON *.* TO `reader`@`%`",
		"GRANT ALL PRIVILEGES ON `shop`.* TO `reader`@`%`",
		"GRANT `FILE`@`%` TO `reader`@`%`",
	]);
	await expect(assertReadOnlyGrants(client)).resolves.toBeUndefined();
	expect(query.mock.calls.slice(1)).toEqual([
		["SET ROLE ALL"],
		[{ sql: "SHOW GRANTS", rowsAsArray: true }],
		["SET ROLE DEFAULT"],
	]);
});

it("keeps all roles active when the server already activates them on login", async () => {
	const { client, query } = session(
		["GRANT USAGE ON *.* TO `reader`@`%`"],
		"ON",
	);
	await expect(assertReadOnlyGrants(client)).resolves.toBeUndefined();
	expect(query).not.toHaveBeenCalledWith("SET ROLE DEFAULT");
});

it("fails closed when the server omits the global grant row", async () => {
	const { client } = session([]);
	await expect(assertReadOnlyGrants(client)).rejects.toMatchObject({
		code: "permission",
	});
});
