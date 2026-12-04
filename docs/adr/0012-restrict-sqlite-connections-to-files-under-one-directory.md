# ADR-0012: Restrict SQLite connections to files under one directory

Date: 2026-12-04

## Status
Accepted

Accepted by the coordinator under the maintainer's delegation (2026-12-04), after review by Claude Sonnet.

## Context and problem

DBVision will support SQLite as a target database (DBV-9) through the `DatabaseDriver` port (ADR-0010), using `better-sqlite3`. Unlike PostgreSQL, MySQL or SQL Server, a SQLite connection does not name a host and credentials; it names a file path on the server where DBVision runs.

Without a restriction on that path, any signed-in user could open any SQLite file the server process can read, including `<dataDir>/dbvision.db` (`DBVISION_DATA_DIR`), which holds sessions, OAuth tokens and sealed secrets (ADR-0005, ADR-0009). The master key (`<dataDir>/master-key`) and `DBVISION_MASTER_KEY` also live in that directory or in the process environment. Even read-only access to the metadata database exposes application data and encrypted blobs.

The user also sends SQL text (SQL editor, MCP tools, AI chat), so the restriction must hold against hostile SQL, not only against a hostile `file` setting. Checked on 2026-12-04 against `better-sqlite3` 13.2.0 (the version range in `package.json`; sources from the npm tarball, prebuilt binary run on Node 25.8.0, `engines` asks for Node 26 or later):

- `readonly: true` opens the file with `SQLITE_OPEN_READONLY`, so it is never created or written. `fileMustExist` adds nothing for a read-only open, but a missing file is reported as `SQLITE_CANTOPEN`.
- `ATTACH '<path>' AS x` is reported as read-only by `stmt.readonly`. It succeeds on a read-only connection with any file the process can read, and the next statement can read the attached file. The path in the SQL text is not subject to any check we run on `settings.file`.
- `VACUUM INTO '<path>'` is not stopped by a read-only connection: it wrote a new file in the experiment. `stmt.readonly` is `false` for it, as it is for `PRAGMA user_version = n` and `PRAGMA journal_mode = DELETE`.
- Other PRAGMAs (`cache_size`, `temp_store`, `writable_schema`, `query_only`) are reported read-only and change the state of the connection for later statements.
- The SQL function `load_extension()` fails with "not authorized". The JavaScript method `db.loadExtension()` does load a library, so the adapter must never call it. The build compiles with `SQLITE_USE_URI=0`, so `file:` URIs are not interpreted.
- A read-only open of a database in WAL mode creates `-shm` and `-wal` files next to it, and fails with `SQLITE_READONLY_DIRECTORY` when the directory is not writable.
- `worker.terminate()` does not interrupt a query running in native code. A recursive CTE counting to 400 million ran 28 seconds in a worker that was terminated after 1 second. The worker exited when SQLite returned, and the API's event loop stayed free throughout. `better-sqlite3` exposes no interrupt, and compiles without the progress handler.
- Several statements in one call are refused by `prepare` ("more than one statement").

In addition, `better-sqlite3` is synchronous. Running user SQL on the main thread would block the single-process Hono API and SPA server (ADR-0004), and `timeoutMs` (ADR-0010) would not stop it.

Out of scope: uploading SQLite files through the UI, writing to target SQLite databases, loading SQLite extensions, and protecting against an operator who places hostile files or links in `DBVISION_SQLITE_DIR`.

## Decision criteria

1. **Isolation from application metadata and host files**: users can only read SQLite files under the directory the operator exposes, never `DBVISION_DATA_DIR` or other host files, whether the path comes from `settings.file` (`..`, absolute paths, symbolic links) or from SQL text (`ATTACH`).
2. **Safe default**: SQLite target connections are disabled unless the operator configures a directory.
3. **Read-only enforced by the engine**: nothing is written, created or exported, whatever the SQL text, without recognizing statements in the text (ADR-0010 criterion 2).
4. **Bounded execution**: a slow or runaway query neither blocks the event loop nor keeps consuming CPU after `timeoutMs`.
5. **No new runtime dependency**: reuse `better-sqlite3` and Node.js built-in modules.

## Considered options

### A. Opt-in `DBVISION_SQLITE_DIR`, canonical path check, read-only open, one handle per call, in a child process killed on timeout
- SQLite is disabled unless `DBVISION_SQLITE_DIR` is set.
- The path is checked as described in Decision, on every open. A fresh read-only handle is opened for each call and closed after it, so `ATTACH` and PRAGMA state never reach a later call.
- Statements that SQLite does not report as read-only (`stmt.readonly === false`) are refused before they run.
- A `node:child_process` child per driver instance runs the queries, with an empty environment. On `timeoutMs` the parent sends `SIGKILL`; the next call starts a new child.
- Meets all five criteria without a dependency (criterion 3 relies on `stmt.readonly`, an engine answer, not on parsing).
- Cons: a process start after each timeout and on first use (cost not measured), and IPC serialization of results.

### B. Same as A, but in a `node:worker_threads` worker terminated on timeout
- Same path check, read-only open and `stmt.readonly` guard.
- Fails criterion 4: `terminate()` cannot interrupt native code (28 s measured, see above). The caller can answer `timeout` at `timeoutMs`, but the thread keeps a CPU until the query ends, and repeated slow queries stack up. Needs a cap on abandoned workers to bound it.
- Cheaper to start than a process and shares memory limits with the main process through `resourceLimits`, which cover only the JavaScript heap.

### C. Allow any readable file path (blocklist only `DBVISION_DATA_DIR`) on the main thread
- Fails criterion 1: any other SQLite file readable by the process (other services' databases, mounted volumes) is open to users, and `ATTACH` reaches the same files.
- Fails criterion 2: SQLite is enabled by default with broad filesystem access.
- Fails criterion 4: the event loop is blocked and the query cannot be cancelled.

### D. Allow only uploaded SQLite files in a dedicated directory managed by DBVision
- Users upload `.db`/`.sqlite` files through the API instead of naming server paths.
- Meets criteria 1 and 2, and combines with A or B for criterion 4.
- Fails the self-hosted use case of mounting an existing directory of SQLite files into the container, and needs upload, quota and lifecycle management that are out of scope for v1.

## Decision

Option A. It is the only option that meets criterion 4 (a killed process stops consuming CPU) next to criteria 1 to 3 and 5. Option B is a smaller step that leaves the CPU problem open.

1. **Opt-in directory.** SQLite target connections are disabled while `DBVISION_SQLITE_DIR` is unset. A value that is not an absolute path to an existing directory is a configuration error reported at startup, not a silent fallback.
2. **Path check**, run on every open, in this order:
   1. Refuse a `file` that contains a NUL character.
   2. Resolve `settings.file` against `DBVISION_SQLITE_DIR` with `path.resolve` (an absolute `file` stays absolute) and check containment lexically. A path outside is refused with `DriverError("permission", ...)` before the filesystem is touched, so the answer does not reveal whether a file outside the directory exists.
   3. Take `fs.realpath` of the directory and of the file. A missing file is `DriverError("connection", ...)`. Check containment again on the real paths, by path segments with `path.relative` (never a string prefix, so `/data2` is not inside `/data`). A symbolic link that leaves the directory is refused with `permission`.
   4. Refuse a real path inside the real `DBVISION_DATA_DIR`, with `permission`. This covers `dbvision.db`, `master-key` and `auth-secret`, including when the SQLite directory contains or sits inside the data directory.
   5. Require a regular file (`fs.stat`), so a FIFO or device cannot block the open.
   6. Open the real path, not the path the user gave.
3. **Read-only open.** `new Database(realPath, { readonly: true, fileMustExist: true, timeout })`, with `timeout` no larger than `timeoutMs` so the busy wait cannot outlast it. The adapter never calls `loadExtension` or `unsafeMode`.
4. **Statements.** Each call opens its own handle and closes it in `finally`. Before running, `prepare` rejects several statements and the adapter refuses any statement with `stmt.readonly === false` with `DriverError("read-only", ...)`. This guard is required: the read-only open does not stop `VACUUM INTO`. `ATTACH` is allowed to run but cannot outlive its call, so it never gives access to a second file; its error messages may still tell whether a file outside the directory exists.
5. **Execution unit.** A child process (`child_process.fork`) per driver instance, started on first use, with `env: {}`, so `DBVISION_MASTER_KEY` and other variables do not reach it, and a V8 heap limit through `execArgv` (`--max-old-space-size`). Requests and results go over IPC as JSON-safe values (ADR-0010). On `timeoutMs` the parent kills the child with `SIGKILL`, answers `DriverError("timeout", ...)` and starts a new child on the next call; `close()` kills it.

The coordinator's approved plan for DBV-9 chose a worker thread and a `DETACH` after each statement. The checks above show that neither holds up (worker not interruptible, `DETACH` after the statement depends on the statement succeeding). This ADR replaces both.

## Consequences

### Positive
- Operators decide the exact directory exposed, and `dbvision.db` cannot be opened as a target database, by path or by `ATTACH`.
- Symbolic link escapes, `..` and absolute paths are blocked by checking real paths; paths outside the directory give no existence signal.
- A query that exceeds `timeoutMs` is killed with its process, and CPU and memory are freed. The event loop is never blocked.
- Read-only rests on engine answers (`readonly: true`, `stmt.readonly`), with no SQL parsing.
- No new dependency.

### Negative
- Self-hosters must set `DBVISION_SQLITE_DIR` and mount or place SQLite files inside it; SQLite is unavailable out of the box.
- Process start cost on first use and after each timeout, and result serialization over IPC. Both are unmeasured; the DBV-9 adapter PR must measure them.
- Check and open are two steps: SQLite opens the real path again, so a symbolic link swapped in between is followed. DBVision never writes in the directory, so only someone who can already write there can exploit it. The operator must keep that directory writable only by trusted accounts. Hard links to a file outside the directory and bind mounts are not detected either.
- A read-only open of a WAL-mode database writes `-shm` and `-wal` files in the directory, and fails when the directory is read-only. A directory mounted read-only works for databases in rollback-journal mode, not WAL.
- The memory limit covers the JavaScript heap of the child. SQLite's own memory and temporary files are bounded only by the timeout.
- Users see the absolute server path of the opened file (`PRAGMA database_list`, error messages).
- Any PRAGMA reported read-only still runs, within its call. This is accepted: a new handle per call discards its effect.

### Follow-up
- DBV-9 adapter PRs implement this ADR in the layout set by ADR-0011 (SQLite adapter of `DatabaseDriver` in the target databases slice), with `{ engine: "sqlite"; file: string }` as the settings variant (DBV-6).
- Update the DBV-9 plan comment: child process instead of worker, new handle per call instead of `DETACH`.
- Required tests, each proving a claim above: path inside, outside, `..`, absolute, symbolic link out, the data directory and a directory that contains it, FIFO, unset variable; `INSERT`, `CREATE TABLE` and `VACUUM INTO` refused with no file written; `ATTACH` of a file outside the directory followed by a read of it fails in the next call; `load_extension()` fails; a recursive CTE stopped by `timeoutMs` leaves no running process and the next call works; the child environment does not contain `DBVISION_MASTER_KEY`.
- Document `DBVISION_SQLITE_DIR`, the WAL note and the trusted-directory requirement in `README.md`.

## Links
- ADR-0004 (single TypeScript process with Hono API and React SPA)
- ADR-0005 (application metadata in SQLite through Drizzle)
- ADR-0009 (encrypt stored secrets with AES-256-GCM)
- ADR-0010 (access target databases through a driver port)
- ADR-0011 (architecture, being written)
- Kaneo ticket DBV-9
- Checked on 2026-12-04: `better-sqlite3` 13.2.0 sources (`src/objects/database.cpp`, `lib/database.js`, `deps/defines.gypi`) and runs of the prebuilt binary on Node 25.8.0 for every behavior listed in the context.
