# ADR-0005: Store application metadata in SQLite through Drizzle

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-04)

## Context and problem

DBVision needs its own storage, separate from the target databases it explores. It holds users and sessions, OAuth clients and tokens for MCP (ADR-0006), saved connections to target databases with their credentials, LLM provider keys, saved queries and charts.

This data is relational: users own connections, queries belong to connections, tokens belong to clients and users. Its schema will change with every release, and self-hosters upgrade by pulling a new image, so migrations must apply without a manual step.

The product ships as one container (ADR-0004). v1 runs one application instance per installation.

Out of scope: how credentials and keys are encrypted at rest, and the drivers for target databases.

## Decision criteria

1. No extra service for self-hosters to install, configure or back up.
2. Relational queries and constraints (foreign keys, unique keys) for the data above.
3. Versioned schema migrations, applied by the application at startup.
4. Supported by Better Auth's database adapters (ADR-0006).
5. Backup and restore by copying files from the data volume.

## Considered options

### A. SQLite file on the data volume, accessed through Drizzle
- Embedded in the process. Nothing else to run (criterion 1).
- Full SQL with foreign keys and unique constraints (criterion 2).
- Drizzle Kit generates SQL migration files from the TypeScript schema, and `migrate()` applies the pending ones at runtime (criterion 3).
- Better Auth's Drizzle adapter supports `provider: "sqlite"` (criterion 4).
- The database is one file in the data volume (criterion 5). A consistent copy needs SQLite's backup API or a stopped process.
- Cons: one writer at a time, and one application instance per database file.

### B. PostgreSQL
- Fails criterion 1: one more container to run, configure, upgrade and back up.
- Meets criteria 2 to 4, with Drizzle too.
- Backup needs `pg_dump` or volume-level tools (criterion 5 weak).
- Its main gain is several application instances on one database, which v1 does not need.

### C. Embedded key-value store
- Meets criterion 1 and criterion 5.
- Fails criterion 2: relations and constraints are written by hand in application code.
- Fails criterion 3: no migration tooling, so data upgrades are hand-written scripts.
- Better Auth would need an adapter written by the project (criterion 4).

## Decision

Option A. It is the only option that meets all five criteria. PostgreSQL would only pay off with several application instances, which is outside v1.

The application runs the pending migrations at startup, before it accepts requests. A failed migration stops startup.

## Consequences

### Positive
- Self-hosters run one container with one volume.
- The schema lives in TypeScript and migrations are generated, reviewed and versioned with the code.
- Better Auth tables live in the same database as the rest of the metadata.

### Negative
- One instance per installation. Horizontal scaling or high availability later means moving to PostgreSQL. Drizzle schemas are written per dialect (`sqlite-core` and `pg-core`), so that move rewrites the schema and needs a data migration tool.
- Concurrent writes serialize. Heavy write load (query history, audit logs) can contend with auth writes. Unknown until measured.
- A migration that fails or corrupts data hits every self-hoster on upgrade, with no operator in the loop. Migrations hit the risk gate (ADR-0001) and need a backup step before they run.
- The data volume must be a local disk. SQLite on network file systems is not safe for locking.
- The SQLite driver is a native module, so the image build must compile or fetch it for each target architecture.

### Follow-up
- Scaffold ticket: pick the SQLite driver, enable WAL mode and foreign keys, and write a test that runs all migrations on an empty database.
- Before the first release: document backup and restore for self-hosters, and back up the database file automatically before running migrations.
- Later ticket: encryption at rest for stored credentials and LLM keys.

## Links
- Docs checked with Context7 on 2026-12-04:
  - Drizzle ORM (`/drizzle-team/drizzle-orm-docs`, `drizzle-orm` 0.45.4 on npm): `sqlite/migrations.mdx`, `drizzle-kit generate` then `migrate()` from `drizzle-orm/better-sqlite3/migrator`.
  - Better Auth (`/better-auth/better-auth`, `better-auth` 1.7.29): `docs/adapters/drizzle.mdx`, `drizzleAdapter(db, { provider: "sqlite" })`.
- ADR-0001, ADR-0004, ADR-0006
- [Stack](../architecture/stack.md)
