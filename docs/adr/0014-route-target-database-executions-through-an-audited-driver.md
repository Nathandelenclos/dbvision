# ADR-0014: Route target database executions through an audited driver

Date: 2026-12-05

## Status
Accepted

Accepted by the coordinator under the maintainer's delegation (2026-12-05), after review by Claude Sonnet.

## Context and problem

DBV-26 needs a record of who accessed a saved connection, which feature initiated the call, and how it ended. The schema explorer and data grid use the `DatabaseDriver` port. The SQL editor and future MCP and assistant tools will use it too. DBV-12 also needs to load a past statement back into the editor from the same history.

The audit record lives in DBVision's SQLite metadata database. Anyone who can read the application volume or its backups can inspect plaintext in that database. SQL text, including failed or refused statements, can contain passwords in `CREATE USER`, tokens in literals, or personal data in comments. The application cannot reliably identify all such values across the dialects it accepts. Grid filters can contain sensitive values too.

The log covers calls through saved connections. Connection tests and driver close calls, log export, and an administrator view across users are outside scope.

## Decision criteria

1. Cover each execution at one shared boundary, across engines and callers, with attribution taken from authenticated server context.
2. Commit an audit record before releasing a result. Record failed driver calls too.
3. Give the connection owner SQL editor history from the same table and limit sensitive data retained by the log.
4. Bound the recorded payload and expire old records using the existing metadata database.

## Considered options

| Option | Coverage and attribution (1) | Record before result (2) | History and privacy (3) | Storage and operations (4) |
| --- | --- | --- | --- | --- |
| Log in each caller and insert synchronously | Each UI route and tool must apply the same rules. A new caller can miss them. | Possible where each caller implements it. | Can share one table. Captured fields may diverge by caller. | Same SQLite retention job. More write sites to maintain. |
| Decorate the driver and record asynchronously | One wrapper receives authenticated context for each use of a saved connection. | A process exit or write failure can leave a returned result without a record. Waiting for the queue to commit restores the dependency on the write. | Can share one table and one payload policy. An in-memory queue holds payloads pending insertion. | Needs a backlog limit and error handling for pending writes. |
| Decorate the driver and insert synchronously | One wrapper receives authenticated context for each use of a saved connection. | The insert must commit before the call completes for its caller. | One history source and one place to limit captured fields. | One SQLite write per call on the request path, with batched retention. |

For statement content, metadata alone would avoid storing arbitrary SQL and meet the audit attribution need. It would also remove DBV-12's ability to reload past SQL. A plaintext prefix would retain that ability for short queries and put their secrets directly in a copy of the metadata database. A bounded, encrypted prefix limited to the SQL editor keeps the history function for complete statements. It leaves the owner and anyone holding both the data and the key able to read sensitive text. This proposal takes that trade-off. Truncation sets a size limit and leaves anything sensitive within the prefix intact.

## Decision

Decorate the driver and insert synchronously. It is the only option that meets criteria 1 and 2 together: one wrapper sees every call to a saved connection with server-side attribution, and no result leaves before its row commits. It meets criteria 3 and 4 through one table, one payload policy and the existing metadata database. The asynchronous variant fails criterion 2, and per-caller logging fails criterion 1.

### Record executions at `openDriver`

The connections slice authorizes the user and obtains the driver for the saved connection through `openDriver`. It returns an audited decorator for the current call context. A cached underlying driver may be reused. Each wrapper binds the current actor, connection, origin and optional verified MCP client ID. The `query-log` slice (`src/server/query-log/`, ADR-0011) owns the recording port (in `domain/`), the decorator (in `application/`) and the Drizzle adapter (in `infrastructure/`). The decorator wraps the `DatabaseDriver` port exposed by `target-databases`. The composition root gives `openDriver` the decorator, bound to the Drizzle adapter, so `connections` uses `query-log` only through its application layer. Feature code gets a driver from `openDriver` and never sees the recorder. The connections slice is the sole production caller of the engine registry, which supersedes the `src/server/executions/` path in the DBV-26 plan.

The decorator records one row per `execute`, `readPage` and `introspect` call, on success or failure. It measures the call with a monotonic clock and inserts after the driver settles. On insert success it returns the driver's result or rethrows the original driver error. If recording fails, the request fails with a generic audit-storage error and withholds the target result. When the driver call and the insert both fail, the audit-storage error wins. The server's diagnostic log gets the error name and the `DriverError` code, never the SQL or the engine message, which can echo literals. `test` and `close` pass through. Adapter-internal statements count as part of their enclosing port call.

The server assigns `explorer` or `sql-editor` at the corresponding authenticated entry point. Future MCP tools use `mcp`, with the user and client ID resolved from the verified OAuth authorization and the usual connection ownership check. Future in-app tools use `assistant`, with the initiating authenticated user and no MCP client ID. A request body or tool argument cannot supply the origin or actor. The origin is stored as text and validated in the domain, with no database `CHECK`, so a new origin needs no migration. An introspection cache hit that makes no driver call creates no row, because DBVision did not touch the target.

### Record only the fields needed for audit and history

| Fields in `execution` | Contents |
| --- | --- |
| ID, `created_at`, `user_id`, `connection_id` | Stable row ID, UTC time when the call began, authenticated actor and saved connection. Foreign keys to user and connection cascade on deletion. |
| `origin`, `mcp_client_id`, `operation` | Server-assigned origin, verified client ID for MCP only, and `execute`, `readPage` or `introspect`. |
| `statement`, `statement_truncated` | For `sql-editor` executions, retain at most 8,192 UTF-8 bytes of the original SQL, ending on a character boundary. Seal the prefix with the existing ADR-0009 secret box before writing to SQLite, in a column typed `SealedSecret`. A sealed 8,192-byte prefix takes 10,966 characters, measured with `createSecretBox`. Mark clipped statements explicitly. Other `execute` origins and `introspect` leave the field empty. |
| `page_details`, `page_details_omitted` | For `readPage`, retain schema, table, ordering, and filter columns and operators as JSON. Omit filter values. If the JSON exceeds 8,192 UTF-8 bytes, store null and mark the omission. |
| `duration_ms`, `status`, `error_code`, `row_count`, `truncated` | Elapsed driver time and `ok` or `error`. On failure, record the stable `DriverError` code, or `other` for an unexpected error. For a successful `execute` or `readPage`, count the rows returned by the driver and copy its result truncation flag. Both result fields are null on errors and `introspect`. |

Never record result rows, schema introspection responses, connection credentials or settings, OAuth tokens, LLM keys or prompts, filter values, or raw error messages and stacks. Keep plaintext SQL out of the metadata database, diagnostic logs and telemetry. A secret manually entered into the SQL editor still survives inside the encrypted text if it falls within the retained bytes. The secret box protects that text in a database-only copy. An operator with access to the running process or a backup that includes both the database and its key can read it. ADR-0009 describes where that key is stored.

The authenticated log query restricts reads to the current connection owner, including requests without a connection filter. Apply owner scope before filtering or decrypting. Only the browser session reads the log. No MCP tool and no assistant tool exposes it, so a prompt-injected model cannot read past statements. The log page shows the saved prefix as plain text, never as HTML, because the content is attacker-controllable. It marks the statement as incomplete when clipped, with a message that only the first 8 KiB is kept. Before execution, the editor tells users that SQL may contain sensitive text, that its first 8 KiB is stored encrypted for the configured retention period, and that it appears in their history.

A row whose statement cannot be opened (a lost or rotated key, a modified value) still lists with its other fields, shows the statement as unreadable, and cannot be reloaded. It never fails the list. The secret box does not bind a sealed value to its row (ADR-0009), so someone who can write to the database could swap two statements. That attacker can already do more, and the effect is a wrong history entry. Encrypted statements cannot be searched in SQL. Filters apply to the other columns, and any text filter would run in the application on one decrypted page.

Key rotation (DBV-40) must treat `execution.statement` like any other sealed column. The value carries the `v1` prefix, so a rotation can open old rows and re-seal them. DBV-40 may instead clear the statements of existing rows, which only loses history that expires within the retention period. This ADR leaves the choice to DBV-40, and the schema PR must not rely on either. The deployment documentation explains the same behavior and the backup boundary. DBV-12 reads `GET /api/executions?origin=sql-editor&connectionId=…` and can reload a statement only if the stored text is complete. There is no separate history table.

### Expire records in batches

`DBVISION_EXECUTION_LOG_DAYS` defaults to 30 when unset. Accept a decimal integer from 1 to 3,650, which keeps the cutoff inside the range of a JavaScript `Date`. A set value that is empty, malformed, zero or out of range stops startup with a configuration error that names the variable. Deleting a connection deletes its log through the connection foreign key. DBV-12 history follows the same deletion and expiry rules.

Start a sweep after startup migrations and repeat every 24 hours with an unref'ed timer. Use one fixed cutoff per sweep, computed from the wall clock in milliseconds. Delete up to 500 records per transaction and yield to the event loop between transactions. Keep a single sweep in flight. A failed sweep is logged without row content, does not stop the server, and is retried at the next scheduled run. The read query applies the current retention cutoff even while a sweep is pending.

Indexes, all ending in `id` for a stable cursor: `(created_at, id)` for the sweep, `(user_id, created_at, id)` for the owner's log, and `(connection_id, origin, created_at, id)` for the per-connection and per-origin reads that DBV-12 history issues. Without the origin column, editor history would scan the many `explorer` rows of a connection. Each index adds write cost to every audited call, which the schema PR measures.

A forward jump of the wall clock expires rows early, and a backward jump delays expiry. `created_at` uses the same clock, so ordering within one process holds. Durations use the monotonic clock. Individual SQLite writes are synchronous in `better-sqlite3`, so batching bounds the work per transaction while disk or lock latency can still delay the event loop.

## Consequences

### Positive

- The explorer, editor and future MCP and assistant tools share the same recording and authorization rules. A feature cannot release a covered result before the record commits.
- The owner can inspect attempts and outcomes across features. The editor uses the same rows for query history. A database-only backup does not expose the SQL text through the statement column.

### Negative

- A full metadata disk or an unavailable log blocks results for every audited query, while sign-in and other reads keep working, so the failure looks partial. DBVision runs one process on one connection to the file (ADR-0004), so contention only comes from another process holding the write lock, such as a backup tool or the `sqlite3` CLI. `better-sqlite3` waits 5,000 ms for that lock by default (`timeout` in the installed `@types/better-sqlite3` 9.6.0 and in `better-sqlite3` 13.2.0, and `openDatabase` keeps the default), then throws, which fails the request. The target call may have already run and can consume resources even if the request fails. A crash between target completion and insert can leave an attempt without a row, and deleting the connection during a call can make the insert fail. We accept the availability cost because a caller receiving a result without its audit row would break the coverage promise. This application log relies on the installation and its storage, and gives no atomic guarantee across the target and metadata databases.
- Each grid page writes one row. For example, 10,000 audited calls per day for 30 days would retain roughly 300,000 rows before sweep lag. Retention limits age only. Traffic, retention, payload sizes and SQLite overhead determine disk use. The effect on request latency and shared metadata writes is unknown until measured.
- Retention and connection deletion remove live rows. Existing backups may retain them, and ordinary deletion does not guarantee immediate file shrinkage or secure erasure. Restoring an older backup can restore earlier log data. SQL that exceeds the cap cannot be reloaded from history. Losing the master key makes every stored statement unreadable, as for connection passwords (ADR-0009). The other columns stay readable.
- An editor row takes up to about 11 KiB once sealed, against well under 1 KiB for other rows. Heavy editor use dominates disk growth.

### Follow-up

- The maintainer's decision that DBV-12 history reads this log implies keeping editor SQL, which may contain secrets, in encrypted form for the retention period. If the maintainer later requires that embedded secrets never be retained, even encrypted, a new ADR supersedes this one and DBV-12's statement reload needs a revised plan.
- Open maintainer question, not decided here: the Grace `db-migrations` convention calls for a pipeline-run migration, while ADR-0005 has the application apply pending migrations at startup and stop if they fail. Until the maintainer reconciles them, ADR-0005 governs the `execution` migration. The schema PR requires the migration risk gate.
- DBV-40 (key rotation) re-seals or clears `execution.statement`, see the decision above.
- In PR 2, test the audit boundary for successful and failed driver calls, storage failure, and the `test` and `close` exclusions. Check the registry import rule, a multibyte statement at the storage cap, both deletion cascades, expiry and invalid retention values, and a row whose statement fails to open. Test the schema migration on an empty metadata database. Measure insert latency and sweep impact under representative grid traffic before adjusting the batch size or introducing another storage limit.
- In PR 3 and DBV-12, test that another user cannot read a log row with or without a filter, that filtered pagination is stable, and that clipped statements cannot be loaded back into the editor.

## Update (2026-12-05)

Built-in chat tools record executions with the `chat` origin, not the `assistant` origin named above. The SQL editor uses `sql-editor`, external MCP tools use `mcp`, and the explorer uses `explorer`. Only `sql-editor` rows keep a statement, so a `chat` execution row has none.

The chat history (DBV-22) is a separate store. `chat_message.parts` keeps message text and the SQL of each `run_query` call. Tool result rows and column values are omitted. DBV-49 seals the parts and `chat_conversation.title` with the ADR-0009 secret box, with authenticated data tied to each table, column and row ID. Both columns take part in ADR-0015 key rotation as skippable history. When a value cannot be opened, its content is unavailable. The owner can still list and delete the conversation, and the model replays only readable messages.

## Links

- [DBV-26 and its approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/rmrpmv0c5a5uwv6smffjww95)
- [ADR-0005: application metadata and startup migrations](0005-store-application-metadata-in-sqlite-through-drizzle.md)
- [ADR-0006: MCP and OAuth](0006-serve-mcp-with-the-official-sdk-behind-better-auth.md)
- [ADR-0009: stored secret encryption](0009-encrypt-stored-secrets-with-aes-256-gcm.md)
- [ADR-0010: target database driver port](0010-access-target-databases-through-a-driver-port.md)
- [ADR-0011: vertical slices](0011-organize-code-in-vertical-slices-with-clean-architecture.md)
- [Migration risk gate](../development/workflow.md#risk-gate)
