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
| `DBVISION_PREVIOUS_MASTER_KEY` | unset | Previous key, for reading during rotation only. Use the same encoding as `DBVISION_MASTER_KEY` and remove it after a successful rotation. |
| `DBVISION_ALLOW_SIGNUP` | `false` | Sign-up is open until the first account exists. Set `true` to let more people create an account. |
| `PORT` | `3000` | HTTP port. |

To rotate the auth secret, or to sign every user out after a leak, set a new `BETTER_AUTH_SECRET` (or delete `auth-secret`) and restart. All existing sessions end.

Back up the master key separately from the database. With the generated key, a backup of the data directory holds the key next to the data it encrypts. Set `DBVISION_MASTER_KEY` from a secret store to keep them apart.

Keep the SQLite target directory writable only by trusted accounts. Target databases in WAL mode may need to create `-shm` and `-wal` files next to the database even when opened read-only. Use rollback-journal mode when placing a target database on a read-only mount.

Testing or using a connection makes the server open a network connection to the host and port a signed-in user entered, including hosts on the server's private network. DBVision has no host allowlist yet: give accounts only to people you trust with that access, or restrict the outbound traffic of the server.

For PostgreSQL connections, use a [dedicated read-only role](docs/guides/postgresql-read-only-role.md).
### Rotate or revoke the master key

The DBVision operator needs the current key, access to the deployment's secret settings, and permission to restart the service. Rotation takes two restarts. During the first, DBVision waits for re-encryption to finish before accepting traffic.

1. Generate a new 32-byte key into a private file. Import it into your secret store, then remove the temporary file once you have verified the import.

   ```sh
   key_file=$(mktemp)
   openssl rand -base64 32 > "$key_file"
   ```

2. Set `DBVISION_MASTER_KEY` to the new key and `DBVISION_PREVIOUS_MASTER_KEY` to the old one. For a generated key, take the old value from `<DBVISION_DATA_DIR>/master-key`. Restart DBVision.
3. Check for `Re-sealed N secrets with the current master key` in the startup log. If DBVision reports an unreadable row, the transaction has rolled back. Restore the last working key configuration while you investigate the reported row.
4. Remove `DBVISION_PREVIOUS_MASTER_KEY`, restart, and test a saved connection. Once that succeeds, delete the unused `master-key` file if the old key came from it. Keep the new key configured.

After a leak, rotate immediately and replace the affected passwords on the target databases, then update the saved connections in DBVision. The leaked key can still decrypt pre-rotation database copies and any old ciphertext retained in SQLite files. Replace any other credentials it protected, including LLM provider keys where stored.

If the key is lost, the secrets it protected are unreadable. Set a new `DBVISION_MASTER_KEY` and leave `DBVISION_PREVIOUS_MASTER_KEY` unset. Edit each saved connection and re-enter its password. A replacement can be saved without decrypting the old password.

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
