import type sql from "mssql";
import { DriverError } from "../../domain/errors.ts";

type Violation = {
	scope: string;
	securable: string;
	permission: string;
	subentity: string | null;
};

// SQL Server resolves grants, denies, ownership, role membership and column permissions.
// Catalog views, DB_NAME() and fn_my_permissions can disagree on collation, so each
// text column of the union says which one it uses.
const violations = `
WITH effective AS (
	SELECT 'server' AS scope, N'' COLLATE DATABASE_DEFAULT AS securable, p.permission_name COLLATE DATABASE_DEFAULT AS permission_name, p.subentity_name COLLATE DATABASE_DEFAULT AS subentity_name
	FROM sys.fn_my_permissions(NULL, 'SERVER') AS p
	UNION ALL
	SELECT 'database', DB_NAME() COLLATE DATABASE_DEFAULT, p.permission_name COLLATE DATABASE_DEFAULT, p.subentity_name COLLATE DATABASE_DEFAULT
	FROM sys.fn_my_permissions(NULL, 'DATABASE') AS p
	UNION ALL
	SELECT 'schema', QUOTENAME(s.name) COLLATE DATABASE_DEFAULT, p.permission_name COLLATE DATABASE_DEFAULT, p.subentity_name COLLATE DATABASE_DEFAULT
	FROM sys.schemas AS s
	LEFT JOIN sys.database_principals AS owner ON owner.principal_id = s.principal_id
	CROSS APPLY sys.fn_my_permissions(QUOTENAME(s.name), 'SCHEMA') AS p
	WHERE ISNULL(owner.is_fixed_role, 0) = 0
	UNION ALL
	SELECT 'object', names.qualified COLLATE DATABASE_DEFAULT, p.permission_name COLLATE DATABASE_DEFAULT, p.subentity_name COLLATE DATABASE_DEFAULT
	FROM sys.objects AS o
	JOIN sys.schemas AS s ON s.schema_id = o.schema_id
	CROSS APPLY (VALUES (QUOTENAME(s.name) + N'.' + QUOTENAME(o.name))) AS names(qualified)
	CROSS APPLY sys.fn_my_permissions(names.qualified, 'OBJECT') AS p
	WHERE o.parent_object_id = 0 AND o.is_ms_shipped = 0
	UNION ALL
	SELECT 'principal', QUOTENAME(d.name) COLLATE DATABASE_DEFAULT, p.permission_name COLLATE DATABASE_DEFAULT, p.subentity_name COLLATE DATABASE_DEFAULT
	FROM sys.database_principals AS d
	CROSS APPLY sys.fn_my_permissions(QUOTENAME(d.name),
		CASE d.type WHEN 'R' THEN 'ROLE' WHEN 'A' THEN 'APPLICATION ROLE' ELSE 'USER' END) AS p
	WHERE d.principal_id <> USER_ID() AND d.type IN ('S', 'U', 'G', 'E', 'X', 'C', 'K', 'R', 'A')
	UNION ALL
	SELECT 'login', QUOTENAME(l.name) COLLATE DATABASE_DEFAULT, p.permission_name COLLATE DATABASE_DEFAULT, p.subentity_name COLLATE DATABASE_DEFAULT
	FROM sys.server_principals AS l
	CROSS APPLY sys.fn_my_permissions(QUOTENAME(l.name), 'LOGIN') AS p
	WHERE l.principal_id <> SUSER_ID() AND l.type IN ('S', 'U', 'G', 'E', 'X', 'C', 'K')
), disallowed AS (
	SELECT scope, securable, permission_name, subentity_name
	FROM effective
	WHERE (scope IN ('principal', 'login') AND permission_name <> 'VIEW DEFINITION')
		OR (scope NOT IN ('principal', 'login')
			AND permission_name NOT IN ('CONNECT', 'SELECT', 'REFERENCES', 'SHOWPLAN', 'UNMASK')
			AND permission_name NOT LIKE 'VIEW %'
			AND NOT (scope = 'server' AND permission_name IN
				('CONNECT SQL', 'CONNECT ANY DATABASE', 'SELECT ALL USER SECURABLES')))
	UNION ALL
	SELECT 'hidden securable', CONCAT(g.class_desc, N' ', g.major_id) COLLATE DATABASE_DEFAULT, g.permission_name COLLATE DATABASE_DEFAULT, NULL
	FROM sys.database_permissions AS g
	JOIN sys.user_token AS token ON token.principal_id = g.grantee_principal_id
	WHERE g.state IN ('G', 'W') AND g.major_id > 0 AND (
		(g.class = 1 AND NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = g.major_id))
		OR (g.class = 3 AND NOT EXISTS (SELECT 1 FROM sys.schemas WHERE schema_id = g.major_id))
		OR (g.class = 4 AND NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE principal_id = g.major_id)))
	UNION ALL
	SELECT 'database', DB_NAME() COLLATE DATABASE_DEFAULT, 'login cannot see its own database principal' COLLATE DATABASE_DEFAULT, NULL
	WHERE NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE principal_id = USER_ID())
)
SELECT TOP (20) scope, securable, permission_name AS permission, subentity_name AS subentity
FROM disallowed`;

const verdictLifetimeMs = 60_000;

export function createPermissionCheck(pool: sql.ConnectionPool) {
	let check: { verdict: Promise<void>; expiresAt: number } | undefined;

	return function assertReadOnly(force = false): Promise<void> {
		if (
			!check ||
			(check.expiresAt !== Infinity &&
				(force || performance.now() >= check.expiresAt))
		) {
			const current = {
				expiresAt: Infinity,
				verdict: pool
					.request()
					.batch<Violation>(violations)
					.then(
						({ recordset }) => {
							current.expiresAt = performance.now() + verdictLifetimeMs;
							if (recordset.length === 0) return;
							const permissions = recordset.map(
								({ scope, securable, permission, subentity }) =>
									`${permission} on ${scope}${securable ? ` ${securable}` : ""}${subentity ? `.${subentity}` : ""}`,
							);
							throw new DriverError(
								"permission",
								`SQL Server login refused. Use db_datareader or GRANT SELECT on the database, schema, or tables. Disallowed permissions: ${permissions.join(", ")}`,
							);
						},
						(error) => {
							current.expiresAt = 0;
							throw error;
						},
					),
			};
			check = current;
		}
		return check.verdict;
	};
}
