# ADR-0012: Restrict SQLite connections to files under one directory

Date: 2026-12-04

## Status
Proposed

## Context and problem

DBVision will support SQLite as a target database (DBV-9) through the `DatabaseDriver` port (ADR-0010), using `better-sqlite3`. Unlike PostgreSQL, MySQL, or SQL Server, a SQLite connection does not authenticate with a network host and credentials; it names a file path on the server where DBVision runs.

Without a restriction on that path, any signed-in user could open any SQLite file the server process can read, including `<dataDir>/dbvision.db` under `DBVISION_DATA_DIR`, which stores user sessions, OAuth tokens, and sealed secrets (ADR-0005, ADR-0009). Even with read-only access, reading that file would expose application metadata and encrypted blobs.

In addition, `better-sqlite3` is a synchronous C++ binding. Running user-submitted SQL on the main Node.js thread would block the single-process Hono API and React SPA server (ADR-0004) and could not be interrupted when `timeoutMs` expires (ADR-0010).

Out of scope: uploading SQLite files through the UI, writing to target SQLite databases, and loading SQLite extensions.

## Decision criteria

1. **Isolation from application metadata and host files**: users can only open SQLite files explicitly exposed by the operator, never `DBVISION_DATA_DIR` or arbitrary host paths, including through `..` traversal or symbolic links.
2. **Safe default**: SQLite target connections are disabled unless the operator opts in by configuring a directory.
3. **Read-only enforcement at the file level**: target files are opened read-only and never created if missing.
4. **Non-blocking execution and timeouts**: a slow or runaway SQLite query does not block the HTTP server event loop and is terminated when `timeoutMs` elapses.
5. **No new runtime dependencies**: reuse `better-sqlite3` and Node.js built-in modules.

## Considered options

### A. Opt-in `DBVISION_SQLITE_DIR` with `realpath` containment, read-only open, and a worker thread
- SQLite is disabled unless `DBVISION_SQLITE_DIR` is set.
- `settings.file` resolves against `DBVISION_SQLITE_DIR`, then through `fs.realpath`; the resolved path must remain inside the resolved `DBVISION_SQLITE_DIR` and outside the resolved `DBVISION_DATA_DIR`. Symbolic links that point outside `DBVISION_SQLITE_DIR` are refused.
- Refused paths and an unset `DBVISION_SQLITE_DIR` raise `DriverError` with code `permission`; a missing file raises `DriverError` with code `connection`.
- `better-sqlite3` opens the file with `readonly: true` and `fileMustExist: true`.
- Queries and introspection run inside a `node:worker_threads` worker per driver instance; on `timeoutMs`, the driver terminates the worker and starts a fresh one on the next call.
- Meets all five criteria without new dependencies.
- Cons: requires operator configuration (`DBVISION_SQLITE_DIR`) before SQLite connections work, and adds worker message-passing overhead per query.

### B. Allow any readable file path (blocklist only `DBVISION_DATA_DIR`) on the main thread
- Allows users to enter any absolute path on the server except `DBVISION_DATA_DIR`.
- Fails criterion 1: any other SQLite file readable by the process (e.g., other services' databases or mounted volumes) remains accessible.
- Fails criterion 2: SQLite is enabled by default with broad filesystem access.
- Fails criterion 4: synchronous `better-sqlite3` calls block the event loop and cannot be cancelled on timeout.

### C. Allow only uploaded SQLite files managed inside a dedicated upload directory
- Users upload `.db`/`.sqlite` files through the API instead of referencing server paths.
- Meets criteria 1 and 2, and could be combined with a worker thread for criterion 4.
- Fails the self-hosted use case of mounting an existing local directory of SQLite files read-only into the container, and requires file upload, quota, and lifecycle management that are out of scope for v1.

## Decision

Option A. It is the only option that isolates both `DBVISION_DATA_DIR` and the rest of the host filesystem while keeping SQLite target connections opt-in, non-blocking, and cancellable on timeout without adding dependencies.

Specifically:

1. **Opt-in directory (`DBVISION_SQLITE_DIR`)**: SQLite target connections are disabled when `DBVISION_SQLITE_DIR` is unset.
2. **Canonical path check**: `settings.file` resolves against `DBVISION_SQLITE_DIR` and through `realpath`. The resolved path must stay inside the resolved `DBVISION_SQLITE_DIR` and outside the resolved `DBVISION_DATA_DIR`. Any symbolic link resolving outside `DBVISION_SQLITE_DIR` is refused with `DriverError("permission", ...)`.
3. **Read-only open**: `better-sqlite3` opens the file with `readonly: true` and `fileMustExist: true`.
4. **Worker thread isolation**: the SQLite adapter runs database operations in a `node:worker_threads` worker, terminating the worker when `timeoutMs` expires and creating a new worker on the next call.

## Consequences

### Positive
- Operators control the exact directory of SQLite files exposed to DBVision users, and `dbvision.db` cannot be opened as a target database.
- Symlink escapes and `..` path traversal are blocked by checking the `realpath`-resolved path.
- Long-running queries (such as expensive recursive CTEs or cross joins) neither freeze the Hono API nor outlive `timeoutMs`.
- Uses only `better-sqlite3` (already installed) and `node:worker_threads`.

### Negative
- Self-hosters must set `DBVISION_SQLITE_DIR` and mount or place target SQLite files inside it; SQLite is unavailable out of the box.
- Terminating a worker on timeout discards any in-flight worker state and incurs worker startup cost on the following call.
- `ATTACH` is treated as a read-only statement by SQLite, so the worker must also detach any database other than `main` and `temp` after each statement to prevent a later query from reading another file.

### Follow-up
- DBV-6 PR 1: add the `sqlite` `ConnectionSettings` variant (`{ engine: "sqlite"; file: string }`) and `src/server/drivers/registry.ts`.
- DBV-9 PR 2 and PR 3: implement the SQLite `DatabaseDriver` adapter with worker-thread execution, path checks, introspection, `readPage`, and `execute`.
- Document `DBVISION_SQLITE_DIR` in `README.md` alongside the other environment variables.

## Links
- ADR-0004 (single TypeScript process with Hono API and React SPA)
- ADR-0005 (application metadata in SQLite through Drizzle)
- ADR-0009 (encrypt stored secrets with AES-256-GCM)
- ADR-0010 (access target databases through a driver port)
- Kaneo ticket DBV-9
