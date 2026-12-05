# Connect to PostgreSQL with a read-only role

Give DBVision its own PostgreSQL login with read access to the data you want to explore. DBVision runs PostgreSQL queries in a `READ ONLY` transaction. PostgreSQL still enforces the login's privileges, and some operations, such as signaling sessions and calling extension routines, can have effects outside that transaction. [PostgreSQL transaction modes](https://www.postgresql.org/docs/18/sql-set-transaction.html)

## Create the login and grant read access

Connect to the target database as an administrator who can create roles and manage grants. In the example, `shop` is the database, `public` is the schema to expose, and `dbvision` is the existing role that creates objects in that schema. Substitute your own names and repeat the schema grants only for schemas you want to expose.

The schema-wide grants below expose every eligible object in the schema. Use them for a schema that contains only tables, sequences and reviewed views you intend to expose. For a mixed schema, grant `SELECT` on individual objects and omit the schema-wide default grants. Exclude foreign tables and views that read through foreign tables or call routines with side effects.

```sql
CREATE ROLE dbvision_reader LOGIN NOINHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE shop TO dbvision_reader;
GRANT USAGE ON SCHEMA public TO dbvision_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO dbvision_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO dbvision_reader;

ALTER DEFAULT PRIVILEGES FOR ROLE dbvision IN SCHEMA public
  GRANT SELECT ON TABLES TO dbvision_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE dbvision IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO dbvision_reader;
```

Set a long random password interactively in `psql` with the command below, so it appears in no command line or script. Store it in your secret manager and enter it in the DBVision connection form with the username `dbvision_reader`. To rotate it, run `\password dbvision_reader` again and update the connection. To cut access at once, run `ALTER ROLE dbvision_reader NOLOGIN;` as an administrator and end its open sessions with `pg_terminate_backend`. Repeat the default grants for each role that actually creates objects, such as a migration role. [PostgreSQL default privileges](https://www.postgresql.org/docs/18/sql-alterdefaultprivileges.html)

```text
\password dbvision_reader
```

Optional session defaults for connections to this database. Adjust the durations for your workload. These settings are defaults and sessions can change them.

```sql
ALTER ROLE dbvision_reader IN DATABASE shop SET statement_timeout = '30s';
ALTER ROLE dbvision_reader IN DATABASE shop SET idle_in_transaction_session_timeout = '30s';
```

## Remove access that comes from other grants

Keep the login out of all role memberships. `NOINHERIT` alone can still allow a login to switch to a granted role with `SET ROLE`. Keep object ownership with a separate role. An owner can alter or drop its objects and regain privileges. Grant only `SELECT` on tables and sequences. This excludes privileges that permit stronger table locks, though `SELECT` itself permits `ACCESS SHARE` locks. [PostgreSQL role membership](https://www.postgresql.org/docs/18/role-membership.html) · [PostgreSQL table locks](https://www.postgresql.org/docs/18/sql-lock.html)

Keep the login unprivileged. Superusers bypass permission checks. `pg_signal_backend` lets the role cancel or terminate other users' backends. `pg_read_server_files`, `pg_write_server_files` and `pg_execute_server_program` grant access to server files or programs. Also check for direct grants on privileged routines and for callable `SECURITY DEFINER` routines that expose the same capabilities. [PostgreSQL predefined roles](https://www.postgresql.org/docs/18/predefined-roles.html)

The login must lack `CREATE` on the database and on every schema, as well as `TEMPORARY` on the database. Those privileges allow creating persistent or temporary objects. Check grants to `PUBLIC`, which apply to every role, including roles with `NOINHERIT`. PostgreSQL grants `TEMPORARY` to `PUBLIC` by default, and older or upgraded databases may grant `CREATE` on the `public` schema. The revocations below affect other users. Grant the privileges explicitly to roles that need them and coordinate the change before applying it to a shared database.

```sql
REVOKE CREATE, TEMPORARY ON DATABASE shop FROM PUBLIC, dbvision_reader;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, dbvision_reader;
```

Apply the schema restriction wherever the verification query finds `CREATE`. Other databases commonly grant `CONNECT` to `PUBLIC` as well. If the login must reach only `shop`, restrict database access for it in your PostgreSQL authentication rules or remove those shared grants on the other databases. [PostgreSQL privileges](https://www.postgresql.org/docs/18/ddl-priv.html)

If installed, keep `dblink` and `postgres_fdw` routines unavailable to the login. The verification query below prints the `REVOKE` statements for routines the login can execute. These statements also revoke the routines from `PUBLIC`, so they break every other role that relies on `dblink` or `postgres_fdw` in this database. Review them, coordinate the change on a shared database and run them as the extension owner or an administrator. Regrant `EXECUTE` to the roles that need the routines. Keep the login out of foreign user mappings, including mappings for `PUBLIC`, and do not grant it `USAGE` on foreign servers or wrappers. A query against a foreign table can reach a remote database independently of grants on the extension's SQL functions. Apply these checks again after extension updates. [PostgreSQL dblink](https://www.postgresql.org/docs/18/dblink.html) · [PostgreSQL foreign data wrapper](https://www.postgresql.org/docs/18/postgres-fdw.html)

Keep `max_prepared_transactions` at `0` if the cluster does not need two-phase commit. This cluster-wide setting disables `PREPARE TRANSACTION`, which can leave a transaction and its locks in place after disconnect. If another application needs prepared transactions, use a separate cluster with the setting disabled for this connection. [PostgreSQL prepared transactions](https://www.postgresql.org/docs/18/sql-prepare-transaction.html)

## Verify the login

Run these checks as an administrator connected to `shop`. The role should have `rolcanlogin` set and all the other flags below cleared. The membership and ownership queries should return zero rows.

```sql
SELECT rolcanlogin, rolinherit, rolsuper, rolcreatedb, rolcreaterole,
       rolreplication, rolbypassrls
FROM pg_roles
WHERE rolname = 'dbvision_reader';

SELECT roleid::regrole AS granted_role
FROM pg_auth_members
WHERE member = 'dbvision_reader'::regrole;

SELECT dbid, classid::regclass AS catalog, objid
FROM pg_shdepend
WHERE refclassid = 'pg_authid'::regclass
  AND refobjid = 'dbvision_reader'::regrole
  AND deptype = 'o';
```

Expect true for `can_connect`, `schema_usage`, `table_select` and `sequence_select`, and false for the other checks. Substitute an exposed table and sequence from your database; the seeded sample database has no sequences, so drop the two sequence checks there. Remove `MAINTAIN` from the check on PostgreSQL 16 or earlier. The schema query should return zero rows across the database, and `max_prepared_transactions` should be `0`.

```sql
SELECT
  has_database_privilege('dbvision_reader', 'shop', 'CONNECT') AS can_connect,
  has_database_privilege('dbvision_reader', 'shop', 'CREATE') AS database_create,
  has_database_privilege('dbvision_reader', 'shop', 'TEMPORARY') AS can_create_temp,
  has_schema_privilege('dbvision_reader', 'public', 'USAGE') AS schema_usage,
  has_table_privilege('dbvision_reader', 'public.orders', 'SELECT') AS table_select,
  has_table_privilege('dbvision_reader', 'public.orders',
    'INSERT, UPDATE, DELETE, TRUNCATE, MAINTAIN, REFERENCES, TRIGGER') AS other_table_privileges,
  has_any_column_privilege('dbvision_reader', 'public.orders',
    'INSERT, UPDATE, REFERENCES') AS other_column_privileges,
  has_sequence_privilege('dbvision_reader', 'public.orders_id_seq', 'SELECT') AS sequence_select,
  has_sequence_privilege('dbvision_reader', 'public.orders_id_seq',
    'USAGE, UPDATE') AS other_sequence_privileges;

SELECT nspname AS writable_schema
FROM pg_namespace
WHERE has_schema_privilege('dbvision_reader', oid, 'CREATE');

SHOW max_prepared_transactions;
```

The queries below should return zero rows. The first reports extension routines on which the role still has `EXECUTE`, even if schema permissions currently prevent a call. The other queries report usable foreign-data wrappers, usable foreign servers and mappings available to the login.

```sql
SELECT format('REVOKE EXECUTE ON ROUTINE %s FROM PUBLIC, dbvision_reader;',
              p.oid::regprocedure) AS revoke_statement
FROM pg_proc AS p
JOIN pg_depend AS d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid
JOIN pg_extension AS e ON d.refclassid = 'pg_extension'::regclass AND d.refobjid = e.oid
WHERE d.deptype = 'e'
  AND e.extname IN ('dblink', 'postgres_fdw')
  AND has_function_privilege('dbvision_reader', p.oid, 'EXECUTE');

SELECT fdwname
FROM pg_foreign_data_wrapper
WHERE has_foreign_data_wrapper_privilege('dbvision_reader', oid, 'USAGE');

SELECT srvname
FROM pg_foreign_server
WHERE has_server_privilege('dbvision_reader', oid, 'USAGE');

SELECT srvname, usename
FROM pg_user_mappings
WHERE umuser IN (0, 'dbvision_reader'::regrole::oid);
```

Connect with the DBVision login and run a test query from the SQL editor. Repeat the checks when you add a schema, a migration role or an extension. [PostgreSQL privilege inquiry functions](https://www.postgresql.org/docs/18/functions-info.html)
