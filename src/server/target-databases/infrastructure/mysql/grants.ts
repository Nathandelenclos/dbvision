import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { DriverError } from "../../domain/errors.ts";

const readPrivileges = new Set([
	"USAGE",
	"SELECT",
	"SHOW VIEW",
	"SHOW DATABASES",
	"PROCESS",
	"REPLICATION CLIENT",
	"SHOW_ROUTINE",
]);

const systemSchemas = ["mysql", "sys", "performance_schema"];
const identifier = /`(?:``|[^`])*`|"(?:""|[^"])*"|[^\s.(),`"]+/u.source;
const grantColumns = String.raw` \((?:${identifier})(?:, (?:${identifier}))*\)`;
const objectPrivilege = `[A-Z_]+(?: [A-Z_]+)*(?:${grantColumns})?`;
const objectGrant = new RegExp(
	String.raw`^GRANT (${objectPrivilege}(?:, ${objectPrivilege})*) ON (?:PROCEDURE |FUNCTION )?(${identifier})\.(${identifier}) TO (.+)$`,
	"su",
);
const columnLists = new RegExp(grantColumns, "gu");

function matchingSystemSchema(identifier: string, wildcardScope: boolean) {
	const quote = identifier[0];
	const schema =
		quote === "`" || quote === '"'
			? identifier.slice(1, -1).replaceAll(quote.repeat(2), quote)
			: identifier;
	if (!wildcardScope) {
		return systemSchemas.find((name) => name === schema.toLowerCase());
	}
	const pattern = Array.from(
		schema.matchAll(/\\(.)|%+|./gsu),
		([token, escaped]) => {
			if (token.startsWith("%")) return ".*";
			if (token === "_") return ".";
			return (escaped ?? token).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
		},
	).join("");
	const matches = new RegExp(`^${pattern}$`, "iu");
	return systemSchemas.find((name) => matches.test(name));
}

function firstWritePrivilege(privileges: string, grantee: string) {
	// MySQL lists static privileges with ", " and dynamic ones with ",".
	return (
		privileges
			.split(/,\s*/u)
			.find((privilege) => !readPrivileges.has(privilege)) ??
		(grantee.endsWith(" WITH GRANT OPTION") ? "GRANT OPTION" : undefined)
	);
}

function refusedPrivilege(
	grants: RowDataPacket[],
	schemaPatterns: boolean,
): string | undefined {
	let foundGlobalGrant = false;
	for (const row of grants) {
		const statement: unknown = row[0];
		if (typeof statement !== "string") continue;
		const global = /^GRANT ([A-Z_, ]+) ON \*\.\* TO (.+)$/u.exec(statement);
		if (global) {
			foundGlobalGrant = true;
			const privilege = firstWritePrivilege(global[1] ?? "", global[2] ?? "");
			if (privilege) return `the global ${privilege} privilege`;
			continue;
		}
		// PROXY lets the account act as another one, whose grants are not inspected.
		if (/^GRANT PROXY ON /u.test(statement)) return "the PROXY privilege";
		const scoped = objectGrant.exec(statement);
		if (!scoped) {
			// Role grants start with a quoted account name. Any other privilege grant
			// that cannot be parsed must not pass unchecked.
			if (/^GRANT [A-Z]/u.test(statement)) {
				return "grants DBVision cannot verify as read-only";
			}
			continue;
		}
		const [, privileges = "", rawSchema = "", object, grantee = ""] = scoped;
		const schema = matchingSystemSchema(
			rawSchema,
			object === "*" && schemaPatterns,
		);
		if (!schema) continue;
		const privilege = firstWritePrivilege(
			privileges.replaceAll(columnLists, ""),
			grantee,
		);
		if (privilege) return `the ${privilege} privilege on the ${schema} schema`;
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
	const [settings] = await client.query<
		(RowDataPacket & { Variable_name: string; Value: string })[]
	>(
		"SHOW GLOBAL VARIABLES WHERE Variable_name IN ('activate_all_roles_on_login', 'partial_revokes')",
	);
	const activateAllRoles = settings.find(
		(row) => row.Variable_name === "activate_all_roles_on_login",
	)?.Value;
	if (activateAllRoles !== "ON" && activateAllRoles !== "OFF") {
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
	const partialRevokes = settings.some(
		(row) => row.Variable_name === "partial_revokes" && row.Value === "ON",
	);
	const privilege = refusedPrivilege(grants, !partialRevokes);
	if (privilege) {
		throw new DriverError(
			"permission",
			`Connect to MySQL with an account without ${privilege}`,
		);
	}
	if (activateAllRoles === "OFF") await client.query("SET ROLE DEFAULT");
}
