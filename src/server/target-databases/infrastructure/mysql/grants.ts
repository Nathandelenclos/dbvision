import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DriverError } from "../../domain/errors.ts";

const globalReadPrivileges = new Set([
	"USAGE",
	"SELECT",
	"SHOW VIEW",
	"SHOW DATABASES",
	"PROCESS",
	"REPLICATION CLIENT",
	"SHOW_ROUTINE",
]);

function refusedPrivilege(grants: RowDataPacket[]): string | undefined {
	let foundGlobalGrant = false;
	for (const row of grants) {
		const statement: unknown = row[0];
		if (typeof statement !== "string") continue;
		const match = /^GRANT ([A-Z_, ]+) ON \*\.\* TO (.+)$/u.exec(statement);
		if (!match) continue;
		foundGlobalGrant = true;
		// MySQL lists static privileges with ", " and dynamic ones with ",".
		for (const privilege of (match[1] ?? "").split(/,\s*/u)) {
			if (!globalReadPrivileges.has(privilege)) return privilege;
		}
		if (match[2]?.endsWith(" WITH GRANT OPTION")) return "GRANT OPTION";
	}
	if (!foundGlobalGrant) {
		throw new DriverError(
			"permission",
			"MySQL did not report the account's global grants",
		);
	}
}

// Known limit: START TRANSACTION READ ONLY cannot stop KILL on other sessions of the
// same account. Give DBVision a dedicated account so only its own sessions are exposed.
export async function assertReadOnlyGrants(
	client: PoolConnection,
): Promise<void> {
	const [[settings]] = await client.query<
		(RowDataPacket & { loginRoles: string })[]
	>(
		"SELECT IF(@@GLOBAL.activate_all_roles_on_login, 'all', 'default') AS loginRoles",
	);
	if (settings?.loginRoles !== "all" && settings?.loginRoles !== "default") {
		throw new DriverError(
			"permission",
			"MySQL did not report its role activation policy",
		);
	}
	await client.query("SET ROLE ALL");
	// SHOW GRANTS without FOR includes the active role privileges and mandatory roles.
	const [grants] = await client.query<RowDataPacket[]>({
		sql: "SHOW GRANTS",
		rowsAsArray: true,
	});
	const privilege = refusedPrivilege(grants);
	if (privilege) {
		throw new DriverError(
			"permission",
			`Connect to MySQL with an account without the global ${privilege} privilege`,
		);
	}
	if (settings.loginRoles === "default") await client.query("SET ROLE DEFAULT");
}
