# ADR-0010: Access target databases through a driver port

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-04)

## Context and problem

DBVision explores databases it does not own: PostgreSQL, MySQL and SQL Server in v1, then SQLite, ClickHouse, DuckDB, MongoDB and Oracle (see [Stack](../architecture/stack.md)). Several features read them: the schema explorer, the data grid, the SQL editor, the MCP tools and the built-in AI chat. Each engine has its own driver library, catalog tables, type names, error codes and way to cap a query.

Constraints:

- Read-only by default (Stack hypotheses). A user, or an LLM following a prompt injection, can send any SQL text to the SQL editor or an MCP tool.
- Results go to the browser and to LLMs as JSON. Driver values such as `bigint`, `numeric`, dates and binary data have no lossless JSON form by default.
- A query can return millions of rows or run for hours. One request must not exhaust the server's memory or hold a connection forever.
- Adapters for other engines are built in parallel by different agents (DBV-8, DBV-9, DBV-29). They must agree on behavior before they are written ([Parallel delivery](../development/parallel-delivery.md#contracts-first)).

Out of scope: where connection settings and credentials are stored (DBV-6), HTTP routes (DBV-10, DBV-11, DBV-12), SSH tunnels, writing to target databases.

## Decision criteria

1. Code outside the adapters never imports a driver library and never branches on the engine.
2. Read-only holds even when the SQL text is hostile. It does not rely on recognizing statements in the SQL text.
3. Every adapter behaves the same on the same input, and a test proves it.
4. Results are bounded in rows and time, and serialize to JSON without loss.
5. An engine error reaches the caller with a stable category that a route can map to a status code, and with the engine's message.

## Considered options

### A. One port with plain types, one adapter per engine, a shared contract suite
- An interface and its data types in `src/server/drivers/port.ts`. Each engine implements it in `src/server/drivers/<engine>/` with its native driver (criterion 1).
- Each adapter enforces read-only with the engine's own mechanism, for example a `READ ONLY` transaction (criterion 2).
- One contract test suite runs against every adapter and its seeded container (criterion 3).
- Cons: each engine needs its own introspection queries and type mapping. The port must cover the common part of very different engines, and some engines will need workarounds.

### B. A query builder or ORM over all engines (Knex, Kysely, Drizzle)
- Hides SQL dialects behind one API for the queries DBVision builds itself, such as paged reads.
- Does not help with introspection: none of them returns indexes and foreign keys in one model for all v1 engines. DBVision would still need per-engine catalog queries.
- User SQL from the editor goes through as raw text, so read-only and row caps still need per-engine code (criterion 2 not met by the library).
- Adds a dependency between DBVision and the drivers that does not cover MongoDB or ClickHouse in v2.

### C. Detect read-only statements by parsing the SQL text
- A SQL parser (for example `node-sql-parser`) rejects anything that is not a `SELECT` before it reaches the engine.
- Fails criterion 2: dialects differ, and functions with side effects (`SELECT nextval(...)`, `SELECT pg_terminate_backend(...)`) parse as `SELECT`. A parser gap becomes a write.
- Could complement option A as a first check, but adds a dependency for a guarantee the engine already gives.

## Decision

Option A, without SQL parsing. It is the only option that meets criteria 1 and 2: option B leaves introspection and read-only to per-engine code anyway, and option C trusts a parser instead of the engine.

The port:

- `introspect(): Promise<DatabaseStructure>`, `readPage(table, { limit, offset, orderBy, filters }): Promise<ResultSet>`, `execute(sql, { maxRows, timeoutMs }): Promise<ResultSet>`, `test(): Promise<void>`, `close(): Promise<void>`. A factory per engine builds a driver from connection settings.
- Structure model: schemas, tables and views, columns (name, engine type, nullable, default), primary key, indexes, foreign keys. Type names stay as the engine reports them.
- Result model: column names and types, rows as arrays of JSON-safe values, and a `truncated` flag. `bigint` and `numeric` become strings, dates become ISO 8601 strings, binary becomes base64.
- `readPage` takes structured sort and filter values, never SQL text. Adapters quote identifiers and pass values as parameters.
- Read-only by the engine: each `execute` runs in a `READ ONLY` transaction with a statement timeout, then rolls back. Where the engine allows it, the row cap uses a server-side cursor, so the server never holds more than `maxRows + 1` rows.
- Errors: adapters throw a `DriverError` with a stable `code` (`connection`, `auth`, `timeout`, `syntax`, `permission`, `read-only`, `other`) and the engine's message. These are failures of an external system, kept on the exception path. Routes map the code to a response.
- One pool per connection, created on first use, with idle clients closed after a delay, and closed when the connection is removed.
- Only `src/server/drivers/` imports driver libraries. The test helpers in `src/server/testing/` also do, to start and seed containers.

## Consequences

### Positive
- Features depend on one interface. A new engine is a new folder that passes the contract suite.
- A hostile statement fails in the engine with the `read-only` code, whatever its syntax.
- The browser and LLMs get the same JSON for the same data, whatever the engine.

### Negative
- Read-only depends on each engine's mechanism. Engines without read-only transactions (MongoDB, ClickHouse in v2) need another guard, such as a read-only database user. Their ADRs must say which.
- `execute` runs one statement per call. Scripts with several statements are rejected.
- Engine-specific objects (PostgreSQL extensions, SQL Server synonyms, MySQL events) are not in the structure model until a feature needs them.
- Offset paging gets slow on deep pages of large tables. The port leaves room for keyset paging later.
- Each adapter costs a contract suite run in CI on a real container. SQL Server alone needs about 2 GB of memory.

### Follow-up
- DBV-7: PostgreSQL adapter and the contract suite.
- DBV-8, DBV-9, DBV-29: other v1 engines, each passing the contract suite.
- DBV-10, DBV-11, DBV-12: routes that call the port and map `DriverError` codes to responses.
- ADR-0011 (2026-12-04) amends the file paths named here: `src/server/drivers/` becomes `src/server/target-databases/`, with the port in `domain/` and the adapters in `infrastructure/<engine>/`. The decisions of this ADR are unchanged.

## Links
- [Stack](../architecture/stack.md)
- [Parallel delivery](../development/parallel-delivery.md#contracts-first)
- ADR-0004
- Docs checked with Context7 on 2026-12-04: node-postgres (`/brianc/node-postgres`, `pg` 8.23.1 in the lockfile), `Pool` options (`idleTimeoutMillis`, `max`) and `queryMode: "extended"`, which sends one statement through the extended query protocol.
