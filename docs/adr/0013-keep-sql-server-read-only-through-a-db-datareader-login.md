# ADR-0013: Keep SQL Server read-only through a db_datareader login

Date: 2026-12-04

## Status
Proposed

## Context and problem

DBVision will support SQL Server as a v1 target database (DBV-29) through the `DatabaseDriver` port (ADR-0010), using `mssql` (`12.8.4` in `package.json`, backed by `tedious` `20.4.3`). Unlike PostgreSQL (`BEGIN READ ONLY`) or MySQL (`START TRANSACTION READ ONLY`), SQL Server has no session-level or transaction-level read-only mode.

`mssql` (`tedious`) exposes `options.readOnlyIntent`, which sets `ApplicationIntent=ReadOnly` in the TDS `LOGIN7` packet. Per Microsoft documentation, that only routes connections to a read-only secondary replica in an Always On Availability Group; it does not enforce read-only on a standalone instance or a primary replica.

Because users, MCP tools, and built-in AI features can send arbitrary SQL text to `execute`, DBVision must enforce read-only through SQL Server's own security and transaction mechanisms rather than SQL text parsing (ADR-0010 criterion 2). The maintainer has also decided that DBVision must **refuse** a login that can write, rather than only warning about it.

Checked against Microsoft Learn (`learn.microsoft.com`) and `node_modules/@types/mssql` (`12.3.2`) / `tedious` (`20.4.3`) on 2026-12-04:

- **Fixed database roles:** `db_datareader` grants `SELECT` on all user tables and views in the database; `db_datawriter` grants `INSERT`, `UPDATE`, and `DELETE` at the database level; `db_ddladmin` grants DDL permissions including `ALTER`, `CREATE TABLE`, and `ALTER ANY SCHEMA`; `db_owner` holds `CONTROL` on the database (all permissions in the database).
- **`sys.fn_my_permissions(NULL, 'DATABASE')`:** Returns effective permissions held by the calling principal on the **database securable**, including permissions inherited through database roles (`db_datawriter`, `db_ddladmin`, `db_owner`, or custom roles). It does **not** return permissions granted directly on a `SCHEMA` securable (for example `GRANT INSERT ON SCHEMA::dbo TO u`) or an `OBJECT` securable (`GRANT INSERT ON dbo.t TO u`), nor principal-level `IMPERSONATE` permissions, nor permissions in other databases or at the server level (`CONTROL SERVER`, `ADMINISTER BULK OPERATIONS`).
- **`IS_SRVROLEMEMBER('sysadmin')`:** Reports whether the connected login is a member of the `sysadmin` fixed server role.
- **`IMPERSONATE` and `EXECUTE AS`:** `EXECUTE AS USER = '...'` or `EXECUTE AS LOGIN = '...'` switches the execution context if the caller holds `IMPERSONATE` on that user or login (or is `db_owner`, `db_securityadmin`, or `sysadmin`). Because `IMPERSONATE` is a permission on a `USER` or `LOGIN` securable, it does not appear in `fn_my_permissions(NULL, 'DATABASE')`.
- **Cross-database and external access:** Three-part names (`other_db.dbo.t`) and `USE other_db` access other databases where the login has permissions. `OPENROWSET(BULK ...)` requires `ADMINISTER BULK OPERATIONS` or `ADMINISTER DATABASE BULK OPERATIONS`; ad hoc remote `OPENROWSET` requires `Ad Hoc Distributed Queries` and remote credentials; `xp_cmdshell` (disabled by default) requires `sysadmin` or `EXECUTE` on `master.dbo.xp_cmdshell` with a proxy account.
- **`tempdb` and `#temp`:** Any login that can connect to a database can create and write local temporary tables (`#temp`, including `SELECT ... INTO #temp`) and table variables (`@t`) in `tempdb`, even when it only holds `db_datareader`.
- **`ROLLBACK` and `SET XACT_ABORT ON`:** `SET XACT_ABORT ON` (available as a T-SQL statement or via `tedious` `options.abortTransactionOnError`) automatically rolls back the transaction on run-time errors (compile errors are unaffected). However, `ROLLBACK` does **not** undo all side effects: `SEQUENCE` increments (`NEXT VALUE FOR`), `IDENTITY` column increments (leaving gaps), table variable (`@t`) mutations (batch-scoped), elapsed time and locks (`WAITFOR DELAY`), or external calls (`xp_cmdshell`, CLR assemblies, `sp_OACreate`, `sp_send_dbmail`, `sp_invoke_external_rest_endpoint`, non-transactional linked server calls).

Out of scope: Windows and Microsoft Entra ID (Azure AD) authentication (SQL logins only in v1), writing to target databases, and server-wide instance hardening outside DBVision's connection.

## Decision criteria

1. **Enforced by the engine, not SQL parsing:** Read-only holds without recognizing statements in SQL text (ADR-0010 criterion 2).
2. **Fail-closed on write-capable logins:** A login that can write in the target database is refused at connection test and pool initialization, rather than only warned about.
3. **Defense in depth:** If a write slips past the login check (for example via an object-level grant), transactional rollback limits its effect.
4. **Stable `DriverError` mapping:** Refused writes map to `read-only`, while missing read permissions map to `permission`.
5. **Clear operator guidance:** Error messages and the connection form explain that SQL Server requires a `db_datareader` login.

## Considered options

### A. Refuse write-capable logins via `fn_my_permissions` and `IS_SRVROLEMEMBER`, plus `XACT_ABORT` + `ROLLBACK` defense in depth
- On `test()` and on the first connection of a `ConnectionPool`, query `fn_my_permissions(NULL, 'DATABASE')` and `IS_SRVROLEMEMBER('sysadmin')`. Refuse any login that is `sysadmin` or holds `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `CREATE TABLE`, `EXECUTE`, `CONTROL`, or `ALTER ANY SCHEMA` on the database, with `DriverError("permission", ...)` naming `db_datareader`.
- Run every `execute` call in a `Transaction` with `SET XACT_ABORT ON` and always end with `ROLLBACK`.
- Meets all five criteria without new dependencies.
- Cons: `fn_my_permissions(NULL, 'DATABASE')` does not inspect schema-level, object-level, `IMPERSONATE`, cross-database, or server-level grants.

### B. Warn on write-capable logins and rely on `BEGIN TRANSACTION` + `ROLLBACK` alone
- Lets `sa`, `db_owner`, or `db_datawriter` connect after a UI warning, relying on `ROLLBACK` to undo writes.
- Fails criterion 2 (maintainer decision to refuse write-capable logins) and criterion 1/3 as a primary guard: `ROLLBACK` does not undo `SEQUENCE` increments, `IDENTITY` gaps, `WAITFOR`, or external calls (`xp_cmdshell`, Database Mail, CLR), and a dropped connection or un-transactional statement could leave side effects.

### C. Exhaustive catalog audit across all objects, schemas, principals, and databases on every connection
- Query `sys.database_permissions`, `sys.server_permissions`, and other databases' catalogs to block every possible object-level, schema-level, `IMPERSONATE`, or cross-database write path.
- Significantly more complex, may require elevated catalog metadata permissions (`VIEW DEFINITION`) that a minimal `db_datareader` login may not hold across other databases, and still cannot audit remote linked server credentials.

## Decision

Option A.

1. **Login capability guard (`test()` and first pool connection).**
   - Query `SELECT IS_SRVROLEMEMBER('sysadmin') AS is_sysadmin` and `SELECT permission_name FROM sys.fn_my_permissions(NULL, 'DATABASE')`.
   - Refuse the connection with `DriverError("permission", ...)` and a message naming `db_datareader` if `is_sysadmin === 1` or the returned database permissions include any of: `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `CREATE TABLE`, `EXECUTE`, `CONTROL`, or `ALTER ANY SCHEMA`.
   - This rejects `sysadmin`, `db_owner` (`CONTROL`), `db_datawriter` (`INSERT`, `UPDATE`, `DELETE`), `db_ddladmin` (`ALTER`, `CREATE TABLE`, `ALTER ANY SCHEMA`), and custom database roles granting those permissions.

2. **Defense in depth on `execute`.**
   - Every `execute` call runs inside a `mssql` `Transaction` (`new sql.Transaction(pool)`) with `SET XACT_ABORT ON` and always ends with `ROLLBACK` in `finally` (ignoring a secondary rollback error if the primary call already failed on a broken connection, matching the PostgreSQL adapter).
   - Requests use `stream = true`, stop collecting after `maxRows + 1` rows via `request.cancel()`, and cancel via a timer on `timeoutMs`.

3. **Error code mapping.**
   - SQL Server permission errors `229` (object), `230` (column/type), `262` (database), and `297` ("The user does not have permission to perform this action") map to `read-only` when the engine message names a write permission (`INSERT`, `UPDATE`, `DELETE`, `ALTER`, `CREATE`, `EXECUTE`, `CONTROL`, `REFERENCES`, `TAKE OWNERSHIP`), and to `permission` when it names `SELECT` or `VIEW DEFINITION` or does not name a permission (which assumes English server messages; `297` in particular does not name a permission and falls back to `permission`).
   - Other mappings: `18456` -> `auth`; `4060` and `ConnectionError` codes (`ESOCKET`, `ETIMEOUT`, `ELOGIN` without SQL error number) -> `connection`; `102`, `156`, `208` -> `syntax`; `ETIMEOUT` or `ECANCEL` triggered by `timeoutMs` -> `timeout`; everything else -> `other`. `position.line` is taken from `RequestError.lineNumber`.

4. **Connection form notice.**
   - The client connection form displays a notice for SQL Server stating that SQL Server has no read-only transaction and that DBVision requires a `db_datareader` login and refuses logins that can write.

## Consequences

### Positive
- Enforced by SQL Server's permission engine without SQL parsing (ADR-0010 criterion 2).
- Common privileged logins (`sa`, `db_owner`, `db_datawriter`, `db_ddladmin`) are refused immediately with an actionable `permission` error naming `db_datareader`.
- `ROLLBACK` with `SET XACT_ABORT ON` limits damage if a write is granted on a single object or schema.
- Write refusals on a `db_datareader` login map to `DriverError("read-only", ...)`, matching the contract suite.

### Negative
- **Schema- and object-level grants (accepted risk):** `fn_my_permissions(NULL, 'DATABASE')` does not see grants made directly on a `SCHEMA` or `OBJECT`. If an operator grants `INSERT` on a single table to a `db_datareader` user, the login check passes; `ROLLBACK` undoes transactional row changes, but non-transactional side effects (`IDENTITY` gaps, `SEQUENCE` increments) still occur.
- **`IMPERSONATE` / `EXECUTE AS` (accepted risk):** `IMPERSONATE` is a principal-level permission not visible in `fn_my_permissions(NULL, 'DATABASE')`. Operators must not grant `IMPERSONATE` on privileged principals to the DBVision login.
- **Cross-database and server-level access (accepted risk):** `fn_my_permissions(NULL, 'DATABASE')` only checks the connected database. A login with `db_datareader` on the target database could still write to another database via three-part names or `USE`, use `OPENROWSET(BULK ...)` if granted `ADMINISTER BULK OPERATIONS`, write through a linked server, or invoke `master.dbo.xp_cmdshell` if explicitly granted `EXECUTE` with a proxy account. Operators must use a dedicated least-privilege SQL login.
- **`tempdb` writes (accepted risk):** `SELECT ... INTO #temp` and table variables (`@t`) succeed for `db_datareader` logins; they are scoped to the session or batch in `tempdb` and cannot alter user databases.
- **`ROLLBACK` limits:** `WAITFOR DELAY` (bounded by `timeoutMs`), `SEQUENCE`, `IDENTITY`, table variables, and external calls are not rolled back.
- **English message assumption:** Inspecting the permission name in errors `229`, `230`, and `262` assumes English server messages; localized SQL Server instances fall back to `permission`.
- **Open questions:**
  - Whether a future hardening pass should also check `sys.database_permissions` for schema/object write grants and `IMPERSONATE`, and `fn_my_permissions(NULL, 'SERVER')` for `CONTROL SERVER` / `ADMINISTER BULK OPERATIONS`.
  - Whether `SET XACT_ABORT ON` is set via `tedious` `options.abortTransactionOnError: true` on `ConnectionPool` or explicitly in the `execute` batch (both must be verified against `mssql` 12.8.4 in PR 3).

### Follow-up
- DBV-29 PR 2: SQL Server driver initialization, permission guard, introspection, error mapping, and `sa` refusal integration test.
- DBV-29 PR 3: `readPage`, `execute` with `Transaction` + `SET XACT_ABORT ON` + `ROLLBACK` + streaming row cap, and `read-only` contract test.
- DBV-29 PR 4: Connection form notice for SQL Server.

## Links
- ADR-0010 (access target databases through a driver port)
- ADR-0011 (vertical slice architecture, in review)
- Kaneo ticket DBV-29 and approved plan
- `mssql` `12.8.4` (`@types/mssql` `12.3.2`, `tedious` `20.4.3`) in `package.json`
- Microsoft Learn references (checked 2026-12-04):
  - `sys.fn_my_permissions (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/relational-databases/system-functions/sys-fn-my-permissions-transact-sql
  - `Database-level roles`: https://learn.microsoft.com/en-us/sql/relational-databases/security/authentication-access/database-level-roles
  - `IS_SRVROLEMEMBER (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/t-sql/functions/is-srvrolemember-transact-sql
  - `EXECUTE AS (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/t-sql/statements/execute-as-transact-sql
  - `SET XACT_ABORT (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/t-sql/statements/set-xact-abort-transact-sql
  - `ROLLBACK TRANSACTION (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/t-sql/language-elements/rollback-transaction-transact-sql
  - `xp_cmdshell (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/xp-cmdshell-transact-sql
  - `OPENROWSET (Transact-SQL)`: https://learn.microsoft.com/en-us/sql/t-sql/functions/openrowset-transact-sql
