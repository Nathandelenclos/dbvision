import type { PoolConnection } from "mysql2/promise";
import { expect, it, vi } from "vitest";
import { assertReadOnlyGrants } from "./grants.ts";

function session(grants: string[], loginRoles = "default") {
	const query = vi.fn().mockResolvedValue(undefined);
	query
		.mockResolvedValueOnce([[{ loginRoles }]])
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
		"all",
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
