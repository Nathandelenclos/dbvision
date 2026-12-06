<img src="assets/icon.svg" width="64" height="64" alt="">

# DBVision

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Nathandelenclos/dbvision/badge)](https://scorecard.dev/viewer/?uri=github.com/Nathandelenclos/dbvision)

Explore any database from your browser: schema, data and SQL. Let AI clients connect through an MCP server with OAuth, and use built-in AI features (chat with your data, natural language to SQL, generated charts) with your own LLM key.

Documentation: [dbvision.delenclosnathan.fr](https://dbvision.delenclosnathan.fr).

DBVision is self-hosted. Stable releases start at 1.0.0 and follow Semantic Versioning.

## Try the public demo

Open [the DBVision demo](https://demo.dbvision.delenclosnathan.fr). Sign in with email `demo@dbvision.delenclosnathan.fr` and password `dbvision-demo`.

Browse a sample shop and run read-only SQL. The demo signs everyone out at the top of each hour (UTC). Sign-up, account changes, connection changes and tests, AI, MCP, and SQL history are unavailable.

## Install with Docker

Pick a version from [GitHub Releases](https://github.com/Nathandelenclos/dbvision/releases). This example uses `1.0.0`. Verify the signature with Cosign v3 and read the digest with `jq`.

```sh
image=ghcr.io/nathandelenclos/dbvision:1.0.0
digest=
verification=$(cosign verify "$image" \
  --certificate-identity https://github.com/Nathandelenclos/dbvision/.github/workflows/release.yml@refs/heads/main \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com) &&
digest=$(printf '%s\n' "$verification" | jq -er '.[0].critical.image["docker-manifest-digest"]')
```

Run the image at the verified digest.

```sh
docker run -d --name dbvision -p 127.0.0.1:3000:3000 -v dbvision-data:/data \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \
  --cap-drop ALL --security-opt no-new-privileges --env DBVISION_MASTER_KEY \
  "$image@${digest:?Verify the image first}"
```

For Docker Compose, download `compose.yaml` from the same GitHub Release. It pins the image by version and digest. Set `image` in the verification commands above to the full `image:` value in that file and run the Cosign check before starting Compose.

```sh
docker compose up -d
```

Open [http://localhost:3000](http://localhost:3000). Both methods persist data under `/data` on a named volume. Export `DBVISION_MASTER_KEY` before starting the container to supply your own key.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DBVISION_DATA_DIR` | `./data` | Directory holding the SQLite metadata database, the generated auth secret and the generated master key. Mount it on a local volume. |
| `DBVISION_SQLITE_DIR` | unset | Absolute path to an existing directory for SQLite target databases. SQLite targets are disabled when unset. Relative connection paths resolve against this directory. |
| `BETTER_AUTH_SECRET` | generated | Secret that signs sessions, at least 32 characters. When unset, DBVision generates one on first start and stores it in `<DBVISION_DATA_DIR>/auth-secret` (mode 0600). |
| `BETTER_AUTH_URL` | unset | Public origin of the instance, such as `https://dbvision.example.com`: scheme and host only, no path. It must be the address MCP clients reach, also behind a reverse proxy. HTTPS is required, except on `localhost` and loopback addresses. When unset, DBVision logs a warning and does not serve OAuth for MCP clients. |
| `DBVISION_MASTER_KEY` | generated | Key that encrypts stored secrets (connection passwords, LLM keys): the base64 encoding of 32 bytes, generate one with `openssl rand -base64 32`. When unset, DBVision generates one on first start and stores it in `<DBVISION_DATA_DIR>/master-key` (mode 0600). |
| `DBVISION_PREVIOUS_MASTER_KEY` | unset | Previous key, for reading during rotation only. Use the same encoding as `DBVISION_MASTER_KEY` and remove it after a successful rotation. |
| `DBVISION_ALLOW_SIGNUP` | `false` | Sign-up is open until the first account exists. Set `true` to let more people create an account. |
| `DBVISION_DEMO_MODE` | `false` | Set `true` only for a public demo with a shared account ([ADR-0019](docs/adr/0019-run-the-public-demo-as-a-read-only-shared-account-enforced-by-the-server.md)). The instance becomes read-only on one seeded connection, with AI, MCP and SQL history off, and it refuses to start on any other metadata database. |
| `DBVISION_LLM_ALLOW_PRIVATE_URLS` | `false` | Allow OpenAI-compatible API endpoints on private networks or loopback (for example, a local Ollama server). Enable only when you trust users to reach those endpoints. |
| `DBVISION_EXECUTION_LOG_DAYS` | `30` | Days to keep execution records. Accepts an integer from 1 to 3650. |
| `PORT` | `3000` | HTTP port. |

To rotate the auth secret, or to sign every user out after a leak, set a new `BETTER_AUTH_SECRET` (or delete `auth-secret`) and restart. All existing sessions end.

With `BETTER_AUTH_URL` set, the auth secret also encrypts the private keys that sign MCP access tokens. DBVision replaces the signing key every 90 days and publishes the old public key for another 30 days. At startup after an auth secret change, DBVision removes the signing keys it can no longer decrypt and logs how many it removed. Better Auth creates a new key on demand if none remain. Access tokens signed by a removed key stop working. MCP clients can use a valid refresh token to obtain a new access token or sign in again.

Back up the master key separately from the database. With the generated key, a backup of the data directory holds the key next to the data it encrypts. Set `DBVISION_MASTER_KEY` from a secret store to keep them apart.

Keep the SQLite target directory writable only by trusted accounts. Target databases in WAL mode may need to create `-shm` and `-wal` files next to the database even when opened read-only. Use rollback-journal mode when placing a target database on a read-only mount.

Testing or using a connection makes the server open a network connection to the host and port a signed-in user entered, including hosts on the server's private network. DBVision has no host allowlist yet: give accounts only to people you trust with that access, or restrict the outbound traffic of the server.

For PostgreSQL connections, use a [dedicated read-only role](docs/guides/postgresql-read-only-role.md).

To connect Claude Code or Codex to the MCP server, see [Connect Claude Code and Codex](docs/guides/connect-mcp-clients.md).

### Rotate or revoke the master key

The operator needs the current key, access to the deployment's secret settings, and permission to stop and start the service. Rotation takes two restarts. During the first, DBVision re-encrypts every stored secret before it accepts traffic.

Run one DBVision instance on the data directory. Stop the old instance before you start the rotated one: do not use a rolling or blue/green replacement for the first restart. An instance that still runs on the old key stops reading secrets once the new one has re-encrypted them.

1. Stop DBVision. Copy the data directory and keep the old key, so you can go back if something goes wrong. Generate a new 32-byte key into a private file, import it into your secret store, then delete the file once you have checked the import.

   ```sh
   key_file=$(mktemp)
   openssl rand -base64 32 > "$key_file"
   ```

2. Set `DBVISION_MASTER_KEY` to the new key and `DBVISION_PREVIOUS_MASTER_KEY` to the old one. For a generated key, take the old value from `<DBVISION_DATA_DIR>/master-key`. Start DBVision.
3. Check the startup log for `Re-sealed N secrets with the current master key`. If DBVision exits with an error naming a table, column and row, nothing was changed. The usual cause is a mistyped previous key. Fix the settings and start again, or restore the old settings.
4. Remove `DBVISION_PREVIOUS_MASTER_KEY`, restart, and open a saved connection. If it opens, delete the unused `master-key` file when the old key came from it. If it does not, put the previous key back and restart. Keep the old key and the copy from step 1 until this check passes.

After a leak, the leaked key opens every copy of the database made before the rotation. Do all of this:

1. Rotate at once, with the steps above.
2. Replace the passwords on the target databases, then update each saved connection in DBVision. Replace any other credential the key protected, including LLM provider keys where stored.
3. Remove old ciphertext from the live files. SQLite keeps deleted rows in free pages, and the write-ahead log can hold old pages. Stop DBVision, then run:

   ```sh
   sqlite3 <DBVISION_DATA_DIR>/dbvision.db "PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);"
   ```

   Then start DBVision again.

4. Destroy every backup, volume snapshot and copy of the data directory made before the rotation, including the automatic ones in `<DBVISION_DATA_DIR>/backups/` and the copy from step 1 of the rotation once the check in step 4 has passed. DBVision cannot reach them, and the leaked key opens them.

If the key is lost, the secrets it protected are unreadable. If an older copy of the key survives anywhere (a backup, the secret store history), rotate with it as `DBVISION_PREVIOUS_MASTER_KEY` instead. Otherwise set a new `DBVISION_MASTER_KEY` and leave `DBVISION_PREVIOUS_MASTER_KEY` unset. Edit each saved connection and re-enter its password. A replacement can be saved without decrypting the old password. SQL editor history saved under the lost key stays unreadable until `DBVISION_EXECUTION_LOG_DAYS` removes it.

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

## Backup and restore

Stop DBVision before copying the entire data volume. For Docker Compose, run `docker compose stop dbvision`. For `docker run`, use `docker stop dbvision`. This example archives the named volume mounted at `/data` and checks that the archive can be listed. Substitute your volume name if it differs: Docker Compose prefixes it with the project name, so check `docker volume ls`.

```sh
backup_dir=$(mktemp -d)
docker run --rm --mount type=volume,source=dbvision-data,target=/data,readonly \
  alpine tar -C /data -cpf - . > "$backup_dir/dbvision-data.tar" &&
  tar -tf "$backup_dir/dbvision-data.tar"
```

Keep the archive in private storage off the data volume. For a full restore, stop DBVision and preserve the current volume. Choose a new volume name and extract the archive into it with ownership and permissions preserved.

```sh
docker volume create dbvision-restored
docker run --rm -i --mount type=volume,source=dbvision-restored,target=/data \
  alpine tar -C /data -xpf - < "$backup_dir/dbvision-data.tar"
```

Mount the restored volume at `/data` and start the image version that created the backup with the original master key and auth secret.

Before applying pending migrations at startup, DBVision copies the existing SQLite metadata database into `<DBVISION_DATA_DIR>/backups/`. The filename `dbvision-<schema-tag>-<UTC-timestamp>.sqlite` identifies the last applied migration and the backup time. DBVision keeps the new backup and up to four previous backups. If backup preparation fails, startup stops before migrating. Check write permissions and free space in the `backups` folder before retrying.

To roll back an upgrade with an automatic backup:

1. Stop DBVision. Move `dbvision.db` and its `dbvision.db-wal` and `dbvision.db-shm` files, if present, out of the data directory. Keep them together so you can recover metadata written after the upgrade.
2. Copy the pre-upgrade backup to `<DBVISION_DATA_DIR>/dbvision.db`. Set mode `0600` and give the container's user ownership of the file.
3. Start the previous image tag using the key that sealed the backup's secrets. Sign in and open a saved connection to verify the restore.

Backups contain sealed secrets and need the same protection as the data volume. An automatic backup contains the metadata database only. Restore the original generated `master-key` file if needed, or supply the original `DBVISION_MASTER_KEY` through your secret store.

## Documentation

- [Contributing](CONTRIBUTING.md)
- [Delivery workflow](docs/development/workflow.md)
- [Releases](docs/development/releases.md)
- [Stack](docs/architecture/stack.md)
- [Architecture decision records](docs/adr/README.md)

## License

Apache License 2.0.
