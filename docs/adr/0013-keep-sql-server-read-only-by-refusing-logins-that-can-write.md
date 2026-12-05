# ADR-0013: Keep SQL Server read-only by refusing logins that can write

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-05)

## Context and problem

DBVision will support SQL Server as a v1 target database (DBV-29) through the `DatabaseDriver` port (ADR-0010), with `mssql` 12.8.4 on `tedious` 20.4.3. ADR-0010 keeps read-only in the engine, with a `READ ONLY` transaction where one exists, and asks engines without one to record their guard in an ADR. SQL Server has no read-only mode for a session or a transaction.

Users, MCP tools and the AI chat send SQL text to `execute`, so the guard must hold against hostile SQL. The maintainer decided that DBVision refuses logins that can change table data in the target database.

Measured on 2026-12-05 on SQL Server 2025 CU11 (the image of `compose.yaml`, x86-64 emulated on an arm64 host, so durations are indicative), with `sqlcmd` and with `mssql` 12.8.4 on Node 25.8.0, and checked against Microsoft Learn (see Links).

Permissions:

- `sys.fn_my_permissions(NULL, 'DATABASE')`, the check of the approved plan, reports only the permissions held on the database itself. It reported no write permission for eleven test logins that then wrote: `INSERT` granted on one table, `UPDATE` on one column, `UPDATE` on a schema, `DELETE` through a role nested in another role, `EXECUTE` on a procedure that inserts, `IMPERSONATE` on a user and on a login, ownership of a table and of a schema, `ALTER` on a role that holds `INSERT`, and `INSERT` on a table hidden by `DENY VIEW DEFINITION`.
- Called on a schema, an object, a user, a role or a login, `fn_my_permissions` returns the effective permissions held there: granted directly, implied by a higher-level permission, or received through a role, and not denied. It reported ten of the eleven cases, and a grant to `public`. A column grant comes as a row of its table. A `DENY` that cancels `db_datawriter` removes the rows. `HAS_PERMS_BY_NAME('dbo.categories', 'OBJECT', 'UPDATE')` returns 0 for the column grant, so it would miss it.
- Catalog views show a login only the securables it owns or holds a permission on, so a grant makes its securable visible. `DENY VIEW DEFINITION` breaks that. Denied on one table, the table leaves `sys.objects` and its grant stays in `sys.database_permissions`. Denied on the database, or `VIEW ANY DEFINITION` denied on the server, the login sees no table, no grant and not even its own row in `sys.database_principals`, and it still inserts.
- A member of `db_datareader` holds `CONTROL` on the schema `db_datareader`, which that role owns. `CREATE SEQUENCE db_datareader.s` succeeded for it. A user with `GRANT SELECT` on the database and no role gets error 15247. After `DROP SCHEMA db_datareader`, a member holds nothing beyond `SELECT`.
- In `master` and `msdb`, every login controls the `guest` schema: a login with no grant anywhere created a sequence in `master.guest`. A login that is `db_datawriter` in another database inserted there with a three-part name, from a connection to the target database.
- A login that knows the password of an application role takes its permissions with `sp_setapprole`. It does not see the role in `sys.database_principals`.

Transactions:

- In a `mssql` `Transaction`, a login that holds `INSERT` ran `COMMIT; INSERT ...`. The row stayed. The batch reported error 266 and `rollback()` failed with error 3903. Without the `COMMIT`, the rollback undid the insert. A transaction that always rolls back undoes mistakes, not hostile SQL.
- With `SET XACT_ABORT ON` (`options.abortTransactionOnError` in `tedious`), a refused write and a cancelled request end the transaction on the server. `rollback()` then rejects with `EABORT`, and the pooled connection stays usable.
- `options.readOnlyIntent` asks an availability group listener for a readable secondary. On the standalone instance, a `db_datawriter` login connected with read intent and inserted.

Server cursors:

- `sp_cursoropen` accepts one `SELECT` and nothing else. Called through `mssql` (`request.execute`) or `sqlcmd`, it refused these and none of them ran: `SELECT 1; SELECT 2`, `INSERT`, `COMMIT; INSERT`, `SELECT ... INTO`, `EXEC` of a procedure that writes, `EXEC sp_setapprole`, `EXECUTE AS`, `SET LANGUAGE`, `USE`, `WAITFOR` and a variable assignment. For writes through the cursor, `mssql` reports 16945 ("The cursor was not declared") as the final error; the initial refusal, 16937 or 16938, appears in `precedingErrors[0]`. The adapter maps that first preceding error in [errors.ts](../../src/server/target-databases/infrastructure/mssql/errors.ts). The two inserts were tried by a login that holds `INSERT` on the table.
- It ran `SELECT` with `OFFSET`, window functions, `UNION`, `OPTION` hints and three-part names. `sp_cursorfetch` returned typed columns plus a `ROWSTAT` column. It refuses `FOR XML` (error 6819) and `FOR JSON` (error 13602).
- Fetching 3 rows of a cross join of several million rows took 31 ms. `request.cancel()` stopped a slow query after 304 ms with `ECANCEL`, and the next call worked. A call takes three round trips: 3.2 ms against 1.1 ms for a plain batch on the local container.
- A `SELECT` can still have a side effect, and each one found needs a permission: `NEXT VALUE FOR` needs `UPDATE` on the sequence, a scalar function needs `EXECUTE`. Both gave error 229 to a login that only reads.

Errors:

- `tedious` sets the session language to `us_english` by default, whatever the login's language. `SET LANGUAGE French` in a batch changed the message of error 229. It cannot run through a cursor.
- Refused as plain batches: `INSERT`, `UPDATE`, `DELETE` and `MERGE` with 229 and the name of the permission, `CREATE TABLE` with 262, `DROP TABLE` with 3701, `TRUNCATE`, `ALTER TABLE` and `CREATE INDEX` with 1088, `CREATE USER` with 15247, a database without access with 916.
- `SELEC 1`, the syntax error of the contract suite, is error 2812 ("Could not find stored procedure"), not 102.
- A refused read of a server view raises 300 then 297. `mssql` reports the last error and keeps the earlier ones in `precedingErrors`.

Out of scope: Windows and Microsoft Entra authentication (SQL logins only in v1), writing to target databases. Not tested: Azure SQL Database, Managed Instance, versions before SQL Server 2025.

## Decision criteria

1. Read-only holds against hostile SQL, without recognizing statements in the SQL text (ADR-0010 criterion 2).
2. A login that can change table data in the target database is refused, at whatever level the write was granted. `test()` fails and no call runs.
3. Read-only does not rest on one mechanism. What the first lets through, a second one stops.
4. The contract suite passes: a write fails with `read-only`, `SELECT 1; SELECT 2` fails, `maxRows` and `timeoutMs` hold.
5. No new dependency.

## Considered options

### A. Refuse any effective permission beyond reading, and run user SQL through a server cursor
- The guard asks the engine, with `fn_my_permissions`, for the effective permissions of the login on the server, the database and every securable it can see, and refuses the login when one of them is not a read permission. Details in Decision.
- `execute` opens the user's statement with `sp_cursoropen`, which the engine restricts to one `SELECT`.
- Meets criteria 1, 2, 3 and 5. The guard refused all eleven logins above and the two cases of a hidden catalog. The cursor refused every write tried, including by a login that can write. For criterion 4, the cases of the contract suite were tried by hand; the suite itself runs with the adapter.
- Cons: refuses members of `db_datareader`. Three round trips per `execute`. No `FOR XML`, `FOR JSON` or procedure call. The guard reads every object: 17 ms on a database of ten objects, 1.56 s on 2,000 tables of 8 columns (emulated, native cost unknown).

### B. Same as A, but ignore schemas owned by a fixed database role
- Accepts members of `db_datareader`, the usual read-only login and the one the ticket names.
- Allows sequence creation in the `db_datareader` schema from another client. This permission cannot change table data. Through DBVision, the cursor refuses `CREATE SEQUENCE`.
- Adds an exception to a security check, to be kept right as SQL Server changes.

### C. The approved plan: a database-level check and a transaction that always rolls back
- `fn_my_permissions(NULL, 'DATABASE')` and `IS_SRVROLEMEMBER('sysadmin')` at connection, then every `execute` in a transaction with `SET XACT_ABORT ON` and a final `ROLLBACK`.
- Fails criterion 2: eleven logins that write pass the check.
- Fails criteria 1 and 3: `COMMIT` in the batch ends the transaction and the write stays.
- Weak on criterion 4: a batch runs every statement it holds, so the adapter could reject `SELECT 1; SELECT 2` only after both ran.

### D. Compute the permissions from the catalog
- Join `sys.database_permissions` with role membership and decide in DBVision what the login can do.
- Rewrites what the engine already answers: permissions implied by a higher one, `DENY` precedence, ownership, column grants. A mistake there accepts a login that writes.
- Options A and B use these views to check grants on securables the login cannot see.

### E. Warn about a login that can write and let it connect
- Fails criterion 2. The maintainer ruled it out.

## Decision

Option B. The guard accepts `db_datareader` members with the fixed role's default permissions. SQL Server enforces the single-`SELECT` restriction through a server cursor.

1. **Guard.** One query, built by the adapter and run as a plain batch, returns the permissions that disqualify the login, 20 rows at most.
   1. It calls `fn_my_permissions` on the server, on the target database, on each schema of `sys.schemas` except schemas owned by fixed database roles, on each top-level object of `sys.objects` that Microsoft did not ship, on each other user, role and application role of `sys.database_principals`, and on each other login of `sys.server_principals`. The exception applies to schema checks. Object checks still cover objects in these schemas.
   2. A permission outside the read list disqualifies. The read list holds `CONNECT`, `SELECT`, `REFERENCES`, `SHOWPLAN`, `UNMASK`, the `VIEW ...` permissions and, on the server, `CONNECT SQL`, `CONNECT ANY DATABASE` and `SELECT ALL USER SECURABLES`. On another principal, only `VIEW DEFINITION` is allowed. The list names what is allowed, so a permission added by a later version is refused until someone reads what it does.
   3. A grant in `sys.database_permissions` to a principal of `sys.user_token`, on an object, schema or principal that the catalog views do not show, disqualifies.
   4. A login that does not see its own row in `sys.database_principals` is disqualified: its catalog is hidden and the guard cannot check it.
   5. Any row makes `test()` and every call fail with `DriverError("permission", ...)`. The message lists the rows and recommends a login with `db_datareader` membership or `GRANT SELECT` on the database, chosen schemas or tables.
2. **Age of the verdict.** The guard runs in `test()` and before the first call of a pool. It runs again before a call when the last check of that pool is older than 60 seconds. It does not run per pooled connection: a permission belongs to the login, and a new connection says nothing about a grant made since the last check.
3. **User SQL through a server cursor.** `execute` calls `sp_cursoropen` with a forward-only, read-only cursor, `sp_cursorfetch` for `maxRows + 1` rows, and `sp_cursorclose` in `finally`. It drops the `ROWSTAT` column. A timer calls `request.cancel()` after `timeoutMs` and the call fails with `timeout`. There is no transaction around it: one `SELECT` leaves nothing to roll back, and a rollback is not a guard. `introspect`, `readPage` and the guard run statements built by the adapter, with values as parameters, as plain requests.
4. **Errors.** The adapter maps the first error of a request, taken from `precedingErrors` when there is one.
   - 16937 and 16938 in `precedingErrors[0]` for a write refused through the cursor: `read-only`. `mssql` reports 16945 as the final error; the adapter maps the first error from `precedingErrors` in [errors.ts](../../src/server/target-databases/infrastructure/mssql/errors.ts).
   - 229 and 230: `permission` when the message names `SELECT` or a `VIEW ...` permission, `read-only` when it names another one. The name is read from the English message. The adapter sets `options.language` to `us_english`, and user SQL cannot change it through the cursor. A message that does not match gives `permission`.
   - 262, 297, 300 and 916: `permission`.
   - 102, 156, 208 and 2812: `syntax`.
   - 18456: `auth`. 4060 and connection errors of `mssql`: `connection`. `ECANCEL` raised by the timer: `timeout`. Anything else: `other`.
5. **Notice in the connection form.** "Use a SQL Server login with SELECT permissions or db_datareader membership in the target database. A db_datareader member can create a sequence in the db_datareader schema from another client. That permission cannot change table data."

The effective-permissions guard supersedes the database-level check in the DBV-29 plan. The server cursor replaces the transaction and streamed request and enforces the row cap. DBV-29 keeps its seeded `db_datareader` login.

## Consequences

### Positive
- A login that can change table data in the target database is refused, whether the write comes from a role, `public`, a schema, an object, a column, ownership, impersonation or a server permission. The refusal says which permission to remove.
- A statement that is not one `SELECT` never runs, even for a login that can write. `COMMIT`, `EXECUTE AS`, `sp_setapprole`, `SET` and `WAITFOR` are refused with it.
- The two layers cover each other. A `SELECT` with a side effect needs a permission the guard refuses. A write the guard missed is not a `SELECT`.
- The server sends at most `maxRows + 1` rows, as ADR-0010 asks.
- No new dependency.

### Negative
- The guard is strict. It refuses `EXECUTE` on a scalar function, and a login with a `DENY` on `VIEW DEFINITION` over the whole database.
- `execute` cannot run `FOR XML`, `FOR JSON`, a stored procedure or a `SET` option such as `SHOWPLAN_XML`. A feature that needs one needs another path and another decision.
- Three round trips per `execute`, and a guard query whose cost grows with the number of objects. Both are measured only under emulation. The adapter PR measures them natively and may reshape the object part of the query while the tests below pass.
- Residual risks:
  - A member of `db_datareader` can create a sequence in the `db_datareader` schema from another client because the fixed role owns that schema. This permission cannot change table data. The cursor refuses sequence creation through DBVision.
  - The v1 guard checks the target database and server-level permissions. In other databases on the instance, the login keeps its grants, and a `SELECT` there can have a side effect. DBV-44 tracks extending the guard to the instance's other user databases. In `master` and `msdb` every login controls the `guest` schema, so a check there would refuse every login.
  - A grant made after a check is seen 60 seconds later at most. The cursor applies meanwhile.
  - Objects shipped by Microsoft are skipped, so that system objects granted to `public` do not refuse every login. Which of them exist in user databases was not measured.
  - A `SELECT` through `OPENQUERY` or `OPENROWSET` runs on a linked server with the login that server maps to ours. Neither layer sees that mapping. Not measured.
  - The password of an application role is not a permission, so the guard cannot see it. The cursor refuses `sp_setapprole`.
- A message in another language than English would turn a refused side effect into `permission` instead of `read-only`. The category changes, not the refusal.

### Follow-up
- Record the effective-permissions guard and cursor decision in the DBV-29 plan. Keep the seeded `db_datareader` login.
- DBV-29 adapter PRs implement this ADR in the layout set by ADR-0011.
- Required tests for the guard. Accept a `db_datareader` member with default permissions while its schema exists, a login with `GRANT SELECT` on the database, and one with `SELECT` on a single table. Refuse `sa`, `db_owner`, `db_datawriter`, `db_ddladmin`, `INSERT` on one table, `UPDATE` on one column, a write on a schema outside the exception, a write through nested roles and through `public`, `EXECUTE` on a procedure, `IMPERSONATE` on a user and on a login, ownership of a table or of a schema outside the exception, `ALTER` on a role, a server permission such as `ADMINISTER BULK OPERATIONS`, a grant on a table hidden by `DENY VIEW DEFINITION`, and a catalog hidden at database and at server level. Refuse a write grant made after an accepted check once the verdict has expired.
- Required tests for `execute`, beyond the contract suite: `COMMIT; INSERT`, `SELECT ... INTO` and `EXEC` of a writing procedure leave no row when run with a login that holds the write permission, with the guard bypassed in the test. `SELECT NEXT VALUE FOR` fails with `read-only` for a seeded login.
- Document in `README.md` how to create the login, and the `FOR XML` and `FOR JSON` limit.

## Links
- ADR-0010 (access target databases through a driver port)
- ADR-0011 (organize code in vertical slices with clean architecture)
- Kaneo ticket DBV-29 and its approved plan
- `mssql` 12.8.4, `@types/mssql` 12.3.2 and `tedious` 20.4.3 in `node_modules`: `options.readOnlyIntent`, `options.abortTransactionOnError`, `options.language` (`lib/connection.js` of `tedious`), `Transaction`, `Request.cancel`, `precedingErrors`.
- Microsoft Learn, read on 2026-12-05:
  - [sys.fn_my_permissions](https://learn.microsoft.com/en-us/sql/relational-databases/system-functions/sys-fn-my-permissions-transact-sql): definition of an effective permission, securable classes.
  - [HAS_PERMS_BY_NAME](https://learn.microsoft.com/en-us/sql/t-sql/functions/has-perms-by-name-transact-sql): same definition, `ANY` not supported for columns.
  - [Metadata visibility configuration](https://learn.microsoft.com/en-us/sql/relational-databases/security/metadata-visibility-configuration): a user sees the securables it owns or holds a permission on.
  - [sys.database_permissions](https://learn.microsoft.com/en-us/sql/relational-databases/system-catalog-views/sys-database-permissions-transact-sql): any user sees its own permissions.
  - [Permissions (Database Engine)](https://learn.microsoft.com/en-us/sql/relational-databases/security/permissions-database-engine): permission check algorithm, `IMPERSONATE`.
  - [CREATE SEQUENCE](https://learn.microsoft.com/en-us/sql/t-sql/statements/create-sequence-transact-sql): needs `CREATE SEQUENCE`, `ALTER` or `CONTROL` on the schema.
  - [Application roles](https://learn.microsoft.com/en-us/sql/relational-databases/security/authentication-access/application-roles): enabled by `sp_setapprole` with a password.
  - [SET XACT_ABORT](https://learn.microsoft.com/en-us/sql/t-sql/statements/set-xact-abort-transact-sql): run-time errors roll the transaction back, compile errors are not affected. The page says nothing about cancelled requests; that part is measured.
  - [Availability group listener connectivity](https://learn.microsoft.com/en-us/sql/database-engine/availability-groups/windows/listeners-client-connectivity-application-failover): read intent routes to a readable secondary.
- Not stated on the pages above, measured only: the fixed-role schemas and what their members can do there, the statements `sp_cursoropen` refuses.
