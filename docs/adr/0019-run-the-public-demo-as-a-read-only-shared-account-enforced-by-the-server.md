# ADR-0019: Run the public demo as a read-only shared account enforced by the server

Date: 2026-12-06

## Status
Proposed

## Context and problem

DBV-57 publishes a demo instance whose credentials are in the README. Anyone can sign in as the same visitor, so every signed-in request has to be treated as hostile. On a regular instance the signed-in user is trusted with their own data, and several features rely on that:

- Creating, editing or testing a connection makes the server open a connection to a host the user names. On the demo host that reaches other services and databases on the same Docker networks.
- AI settings store a provider key and send requests to an endpoint the user names. A shared key would be spent by strangers.
- MCP adds public client registration ([ADR-0016](0016-allow-public-dynamic-registration-for-mcp.md)), client metadata fetched from a URL, consents, grants and tokens ([ADR-0017](0017-enforce-mcp-client-access-with-a-per-request-grant.md)). Each is durable state or an outbound request that a visitor controls.
- Better Auth lets a user change their password or email, list their sessions and revoke them. With one shared account, one visitor can lock the others out or sign them out.
- SQL history and conversations are stored per user ([ADR-0014](0014-route-target-database-executions-through-an-audited-driver.md)). With one account they show every visitor what the others typed, and they grow on a disk that the demo keeps in memory.
- A permitted read still costs CPU, memory and a database connection.

Hiding these features in the client protects nothing: the API is public.

Constraints: one process and one SQLite metadata database (ADR-0004, ADR-0005), no new dependency and no migration, and a regular instance must behave as before. The demo's Postgres role, network isolation, reset job and proxy rate limits belong to the deployment (second pull request of DBV-57) and are outside this ADR. The client changes come later too.

## Decision criteria

1. A visitor cannot make the server reach any host but the seeded database.
2. A visitor cannot change or read what another visitor relies on: the account, the sessions, the connection, anything typed.
3. No stored secret is opened for a feature the demo does not offer.
4. The work one request can cause is bounded.
5. The demo shows the product: schema, data, diagram and SQL written by the visitor.
6. With the flag unset, behaviour does not change.
7. A route or a use case added later is closed on a demo until someone opens it.

## Considered options

### A. A regular instance with public credentials, protected by the deployment only

No application change. The Postgres role, the firewall and the reset job carry everything.

- Criteria 1 and 3: not met. Connection tests, AI endpoints and MCP metadata fetches leave from the application, and only the host firewall stops them. The maintainer has not approved that firewall yet.
- Criterion 2: not met. Any visitor can change the password.
- Criteria 5 and 6: met.

### B. Demo mode with a catalog of reviewed SQL statements

A flag turns off every write, AI, MCP and history. The SQL editor only replays statements from a checked-in list, so no visitor text reaches the database.

- Criteria 1 to 4, 6 and 7: met. Criterion 4 does not depend on the database role.
- Criterion 5: not met. The coordinator rejected it on 2026-12-06: a demo that replays presets does not show the SQL editor.

### C. Demo mode with free read-only SQL under caps

The same flag and the same refusals as B. The visitor writes any statement. The application caps rows, bytes, time and concurrency. The database role is what stops writes and server-side file or program access.

- Criteria 1 to 3, 6 and 7: met, as in B.
- Criterion 4: met for what the application controls. A statement that is expensive within 2 seconds still runs, and whether it can write or read server files is decided by the Postgres role, not by this code.
- Criterion 5: met.

## Decision

Option C, approved by the coordinator under the maintainer's V1 mandate on 2026-12-06 (DBV-57). It is the only option that meets criterion 5 without failing criteria 1 to 3. The cost is that criterion 4 depends in part on the database role, which the deployment pull request must prove in CI before the demo is published.

`DBVISION_DEMO_MODE=true` turns it on. `main.ts` reads it once. Any value other than `true`, `false` or unset stops startup, so a typo cannot start a full instance in place of a demo. A demo also refuses to start with `DBVISION_ALLOW_SIGNUP=true`, or when its metadata database does not hold exactly one user with an email and password credential and one connection to `postgres:5432/shop` as `dbvision_reader`. The rules live in the `demo` slice (`src/server/demo/`, ADR-0011).

Three layers enforce it:

1. **A route allowlist.** On a demo, a gate in front of `/api/*` answers only the listed routes and refuses the rest with 403 `unavailable-in-demo`, before session or route code runs. The list holds health, capabilities, the sign-up status, three auth routes, and the reads of a connection: list, detail, structure, table, diagram, completions, rows and query. The gate also refuses a request body over 32 KiB. A route added later is closed on a demo until it is listed (criterion 7).
2. **A check at the start of each use case a demo turns off.** Connection create, update, delete and both tests, structure refresh, AI settings, chat, SQL generation, chart suggestions, MCP client access and SQL history each call `requireFeature` before they read or write anything, open a secret, or reach a database or a provider. A regular instance passes a function that returns. A demo passes one that throws. The allowlist refuses these requests first, so the throw marks a defect in the allowlist and answers 500.
3. **Composition.** On a demo the composition root loads no provider key, mounts neither `/mcp` nor OAuth discovery, gives Better Auth no OAuth, JWT or client metadata plugin, wraps no driver in the execution log and starts no retention job. Master key rotation rebuilds the demo seed offline.

Better Auth keeps email sign-in, the current session and sign-out. A hook refuses every other endpoint before it runs, and sign-up stays closed even on an empty database. Better Auth's raw logs are disabled in demo mode.

SQL runs with these caps, whatever the request asks for: 100 rows, the 64 KiB serialized row budget that AI tool results already use, a PostgreSQL statement timeout of up to 2 seconds, and four executions at once for the whole instance. A fifth gets 429 at once. Page reads also pass a 2 second statement timeout and hold at most 100 rows.

`GET /api/capabilities` returns `{ demoMode }` without a session, so the client can explain the restrictions before and after sign-in.

### Exceptions to accepted ADRs

These hold on a demo only. The ADRs stay in force everywhere else.

- **ADR-0006 and ADR-0016:** a demo serves no MCP endpoint and no registration, with or without `BETTER_AUTH_URL`.
- **ADR-0017:** no grant can exist on a demo, so nothing reads one.
- **ADR-0014:** a demo records no execution. Every row would name the same account, and the log would fill a disk that the demo keeps in memory.

## Consequences

### Positive

- No visitor request makes the application open a connection, call a provider or fetch a URL other than the seeded database.
- The published password keeps working until the next reset: no visitor can change the account or end another visitor's session.
- The visitor writes SQL and browses real tables.
- A regular instance takes the same code paths as before, with one function call added to 20 use cases.

### Negative

- The demo shows neither AI, MCP nor SQL history.
- The application caps do not make arbitrary SQL safe. Writes, `COPY ... PROGRAM`, server file reads and extensions are stopped by the Postgres role only. Publishing the demo before that role exists and is tested would expose the database.
- The serialized row budget applies after the driver receives the result. The driver can buffer a larger result and its column metadata in Node before serialization. The deployment needs resource isolation and must verify it against oversized results before publication.
- The four statement slots are shared. One visitor can hold them and make the others get 429 until the proxy rate limit applies.
- A demo keeps no application record of what visitors ran.
- The allowlist is one more list to maintain. A new read route stays closed on a demo until someone adds it, and a wrong entry opens a route.
- The image knows the demo stack's host, database and role names. Another demo topology needs a code change.
- The CPU and memory a demo needs under load are unknown.

### Follow-up

- Second pull request of DBV-57 (implementation agent): client banner and disabled controls, the Compose file, the read-only role and the CI test that proves writes, DDL, `COPY ... PROGRAM`, `pg_read_file`, `lo_import`, `dblink`, temp tables and `SET ROLE` fail for it, the reset job and the proxy limits.
- Verify that the demo's PostgreSQL and ingress log configuration excludes visitor statements, cookies and credentials, including on errors and timeouts.
- Maintainer: approve the host firewall rules for the demo stack.

## Links

- [DBV-57 and approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/vw1t29hy1t99wvcv5h15mfln)
- [ADR-0006](0006-serve-mcp-with-the-official-sdk-behind-better-auth.md), [ADR-0011](0011-organize-code-in-vertical-slices-with-clean-architecture.md), [ADR-0014](0014-route-target-database-executions-through-an-audited-driver.md), [ADR-0016](0016-allow-public-dynamic-registration-for-mcp.md), [ADR-0017](0017-enforce-mcp-client-access-with-a-per-request-grant.md)
