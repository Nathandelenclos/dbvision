<img src="assets/icon.svg" width="64" height="64" alt="">

# DBVision

Explore any database from your browser: schema, data and SQL. Let AI clients connect through an MCP server with OAuth, and use built-in AI features (chat with your data, natural language to SQL, generated charts) with your own LLM key.

Status: early development, nothing released yet.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DBVISION_DATA_DIR` | `./data` | Directory holding the SQLite metadata database, the generated auth secret and the generated master key. Mount it on a local volume. |
| `DBVISION_SQLITE_DIR` | unset | Absolute path to an existing directory for SQLite target databases. SQLite targets are disabled when unset. Relative connection paths resolve against this directory. |
| `BETTER_AUTH_SECRET` | generated | Secret that signs sessions, at least 32 characters. When unset, DBVision generates one on first start and stores it in `<DBVISION_DATA_DIR>/auth-secret` (mode 0600). |
| `DBVISION_MASTER_KEY` | generated | Key that encrypts stored secrets (connection passwords, LLM keys): the base64 encoding of 32 bytes, generate one with `openssl rand -base64 32`. When unset, DBVision generates one on first start and stores it in `<DBVISION_DATA_DIR>/master-key` (mode 0600). |
| `DBVISION_ALLOW_SIGNUP` | `false` | Sign-up is open until the first account exists. Set `true` to let more people create an account. |
| `PORT` | `3000` | HTTP port. |

To rotate the auth secret, or to sign every user out after a leak, set a new `BETTER_AUTH_SECRET` (or delete `auth-secret`) and restart. All existing sessions end.

Back up the master key. Without it, DBVision cannot decrypt stored secrets and users must enter them again. With the generated key, a backup of the data directory holds the key next to the data it encrypts: set `DBVISION_MASTER_KEY` from a secret store to keep them apart. Do not delete `master-key` or change `DBVISION_MASTER_KEY` once secrets are stored; key rotation is not supported yet.

Keep the SQLite target directory writable only by trusted accounts. Target databases in WAL mode may need to create `-shm` and `-wal` files next to the database even when opened read-only. Use rollback-journal mode when placing a target database on a read-only mount.

Testing or using a connection makes the server open a network connection to the host and port a signed-in user entered, including hosts on the server's private network. DBVision has no host allowlist yet: give accounts only to people you trust with that access, or restrict the outbound traffic of the server.

For PostgreSQL connections, use a [dedicated read-only role](docs/guides/postgresql-read-only-role.md).

### SQL Server connections

Create a dedicated SQL login and grant it read access in the target database. Run these statements as an administrator, replacing the password placeholder and database name.

```sql
USE master;
CREATE LOGIN dbvision_reader WITH PASSWORD = '<generated password>';
GO
USE [YourDatabase];
CREATE USER dbvision_reader FOR LOGIN dbvision_reader;
ALTER ROLE db_datareader ADD MEMBER dbvision_reader;
```

For narrower access, grant `SELECT` on the required schemas or tables in place of role membership. DBVision checks the login's effective permissions on the server and in the target database and refuses write-capable logins. A `db_datareader` member can create a sequence in that role's schema from another client. See [ADR-0013](docs/adr/0013-keep-sql-server-read-only-by-refusing-logins-that-can-write.md) for the scope of the check.

The SQL editor accepts one `SELECT` per request. Server cursors reject `FOR XML`, `FOR JSON`, and stored procedure calls. In the SQL editor, if the driver rejects a decimal outside its exact range, cast the value to `varchar` in the query. The table browser does this itself.

## Documentation

- [Contributing](CONTRIBUTING.md)
- [Delivery workflow](docs/development/workflow.md)
- [Releases](docs/development/releases.md)
- [Stack](docs/architecture/stack.md)
- [Architecture decision records](docs/adr/README.md)

## License

Apache License 2.0.
