# ADR-0011: Organize code in vertical slices with clean architecture

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-04)

## Context and problem

On 2026-12-04 the server code is flat. `app.ts`, `auth.ts`, `main.ts` and `spa.ts` sit at the root of `src/server`, next to `crypto/` (secret encryption, ADR-0009), `db/` (the metadata database), `drivers/` (the `DatabaseDriver` port of ADR-0010 and its PostgreSQL adapter) and `testing/`. That is 34 files and about 1,800 lines outside test files. The client has `auth/`, `components/ui/`, `lib/` and `routes/`. Each folder got its name from the ticket that created it. No document says where the use case, the repository or the route of a new feature goes.

The next tickets add business capabilities: saved connections with their credentials (DBV-6), the schema, data and SQL routes (DBV-10, DBV-11, DBV-12), then the MCP server and the AI chat.

Constraints:

- Up to 4 implementation agents work at once, each on one ticket in its own worktree. The orchestrator groups tickets into waves from the "Touched areas" they declare ([Parallel delivery](../development/parallel-delivery.md)), so an area has to be a path.
- Agents get their code conventions from Grace, and Grace rules take precedence over conventions inferred from the code ([AGENTS.md](../../AGENTS.md)). The Grace project of DBVision serves the clean architecture, hexagonal architecture, port and adapter, CQRS, bounded context and front-end feature structure talents. The flat layout has no domain or application folder for them to apply to.
- Locally, agents run targeted tests only. Suites that need a real database run in CI. Business rules need tests that run without a database or a driver.
- The risk gate finds authentication and encryption code by path: `^src/server/(auth|crypto)` in `.github/scripts/risk-gate.ts`. Code that moves out of these paths leaves the gate without any check failing.
- One process and one SQLite metadata database (ADR-0004, ADR-0005).

Out of scope: moving the existing files (DBV-41), the tool that runs the architecture test, the internal design of each slice, and the decisions of ADR-0010.

## Decision criteria

1. Several agents deliver in parallel with few conflicts. The touched area of a ticket is one folder, and two tickets on different capabilities do not edit the same files.
2. Business rules and use cases are testable without infrastructure: no database, no driver, no HTTP server.
3. The layout is the one the Grace conventions describe, so an agent applies a talent without translating it and a Grace review checks the structure the code has.
4. The cost fits a small codebase: number of folders and files, mapping code between layers, and the one-time move.

## Considered options

### A. Layered folders at the root of `src/server`
`domain/`, `application/`, `infrastructure/` and `http/` at the root. Each holds the files of every capability.
- Criterion 1: weak. One capability spreads over four folders that every other capability shares. Two tickets seldom edit the same file, but the touched area of each is the whole server, so the orchestrator cannot tell from paths that they are independent.
- Criterion 2: met. Domain and application code sit apart from adapters, as in option B.
- Criterion 3: partial. It follows the dependency rule of the clean architecture and hexagonal talents. It does not follow the bounded context talent, which asks for one module per context, nor the feature structure talent on the client.
- Criterion 4: four folders in total, fewer than option B. The one-time move is the same as in option B. No path separates two capabilities, so a use case can import the repository of another capability without any rule noticing.

### B. Vertical slices with clean architecture inside each
One folder per business capability. Inside it, `domain/`, `application/`, `infrastructure/` and `http/`.
- Criterion 1: met. A ticket works in one slice folder and declares it as its touched area. The composition root (`app.ts`, `main.ts`) is the one place every slice edits, with a few lines each.
- Criterion 2: met, as in option A.
- Criterion 3: met for the slices and the layers. A slice is a bounded context, its layers are those of clean and hexagonal architecture, and the client mirrors the slices as features. The rules chosen below depart from three talent rules as written (see Consequences).
- Criterion 4: the highest cost. Up to four folders per slice, for six planned slices. A slice with few business rules, such as exploration, gets layers that hold little. Values cross layers through mapping code. The rules only hold with an architecture test. Every existing file moves (DBV-41), which conflicts with open pull requests.

### C. Keep the current flat layout
Folders per technical concern, added when a ticket needs one. Routes in `app.ts`.
- Criterion 1: holds today, because each engine adapter has its own folder (ADR-0010). All routes go to `app.ts`, and nothing says where the code of DBV-10 to DBV-12 goes, so parallel agents each pick a place.
- Criterion 2: partial. The `DatabaseDriver` port already lets a test use a fake driver. Nothing keeps a route from calling Drizzle directly, and its tests then need a metadata database. With SQLite that is a temporary file, so the cost is real but small.
- Criterion 3: not met. The talents have no layer to apply to, and each agent decides alone how to reconcile them with the code.
- Criterion 4: the lowest cost. No move, the fewest files, no architecture test.

## Decision

Option B, chosen by the maintainer on 2026-12-04 and recorded on ticket DBV-41. The code follows the same standards as Grace: clean architecture organized in vertical slices, ports and adapters, and CQRS where reads and writes really differ.

Criteria 1 and 3 decide. Option B is the only one where the area of a ticket is one folder and where slices and layers are those the talents describe. Options A and B tie on criterion 2. Option B costs the most on criterion 4. The maintainer accepts that cost, and two rules below limit it: no layer folder without a file, and no CQRS projection where the domain model is enough.

```
src/server/
  <slice>/                 # one per business capability: connections, target-databases, exploration, query-log, later mcp, assistant
    domain/                # entities, value objects, domain errors, ports (interfaces)
    application/
      commands/            # use cases that change state
      queries/             # use cases that read
    infrastructure/        # adapters: Drizzle repositories, engine drivers, external clients
    http/                  # Hono routes (primary adapters)
  auth/                    # identity slice (Better Auth); keeps this path
  crypto/                  # shared kernel: secret box, master key; keeps this path
  db/                      # metadata database and migrations runner (shared infrastructure)
  app.ts, main.ts          # composition root: wires adapters into use cases
src/client/
  features/<slice>/        # pages, components, hooks, API calls of one slice
  components/ui/           # shared shadcn/ui components
```

### Dependencies

- Dependencies point inward: `http/` imports `application/` and never `infrastructure/`, `application/` imports `domain/`, and `infrastructure/` implements the ports that `domain/` declares. `application/` imports neither `infrastructure/` nor `http/`.
- Domain code imports only the domain of its own slice and the shared kernel. It imports no framework, no driver library, no Drizzle and no Hono.
- A port is an interface declared in `domain/`, or in `application/queries/` for the read port of a projection. Its name says what the slice needs and its signatures use domain types, as `DatabaseDriver` does. The adapter carries the name of the technology, as `createPostgresDriver` does. No Drizzle row type and no HTTP payload type enters `domain/`.
- A route parses the request, calls one use case and maps the result or the error to a response. It holds no business rule.
- A route passes the authenticated user to the use case. The use case decides whether that user may act on the data, before it reads or changes anything.
- `app.ts` and `main.ts` are the composition root. Only they import adapters from several slices, to build them and pass them to use cases.

### Slices

- A slice is one business capability with its own vocabulary. It uses another slice only through that slice's application layer or a port it exposes, never through its infrastructure. The use cases and ports a slice offers to others, with the plain types in their signatures, are its contract. Its entities and the rest of its `domain/` stay private.
- `target-databases` exposes the `DatabaseDriver` port of ADR-0010 from its `domain/`. Its engine adapters live in `target-databases/infrastructure/<engine>/`, and outside the test helpers only that folder imports driver libraries. This amends the file paths of ADR-0010 (`src/server/drivers/`), not its decisions.
- `auth/`, `crypto/` and `db/` are not split into the four layers. `auth/` and `crypto/` keep their paths so that the risk gate path rule still applies to them. A slice reaches `db/` only from its `infrastructure/`.
- A slice creates a layer folder when it has a file to put in it. No empty folder and no placeholder file.

### Commands and queries

- A command changes state. It always goes through domain objects and repository ports.
- A query changes nothing. It returns a plain result type of its own, never a domain entity.
- A query may skip the domain model and read a projection shaped for its caller, when that is simpler than loading entities. A projection is derived data, never the source of truth.
- A query that reads a projection declares the read port it needs. An adapter in `infrastructure/` implements that port, for example with one Drizzle select. `application/` still imports no Drizzle.
- A query that needs only what the domain model already gives loads it through the repository port and maps it to its result type. Nothing requires a projection.
- One metadata database serves commands and queries. No separate read store and no event bus.

### Client

- `features/<slice>/` holds the pages, components, hooks and API calls of one slice, under the same name as the server slice.
- `src/client/routes/` stays, because TanStack Router generates the route tree from that folder. A route file declares the path and its guard, then renders a page from a feature.
- A feature imports from another feature only what that feature's `index.ts` exports, never its internal files. Code that several features need goes to `components/ui/` or `lib/`.

### Tests

- Tests sit next to the code they cover.
- Domain and application tests run without infrastructure. In-memory adapters stand in for the ports.
- Adapters have contract tests, such as the shared driver suite of ADR-0010, or integration tests against the real system.
- An architecture test, added with DBV-41, fails CI when a domain file imports infrastructure or a framework, and when a slice imports the infrastructure of another slice.

### Migration

New code follows this ADR from 2026-12-04. DBV-41 moves the existing code with no behavior change. It waited for pull request 3 of DBV-7 (#17), merged on 2026-12-04.

## Consequences

### Positive
- The touched area of a ticket is a slice folder. The orchestrator can put tickets on different slices in the same wave.
- Business rules and use cases have unit tests with in-memory adapters, which agents can run locally.
- An agent places new code from the talent it received, and a Grace review checks the same folders.
- A new engine is a folder under `target-databases/infrastructure/`. No other slice changes.

### Negative
- More folders than the code needs today. About 1,800 lines of server code spread over slices of up to four layers, and some layers will hold one file for a long time.
- Each slice writes mapping code between Drizzle rows, domain objects and responses, which the flat layout does not need. How much is unknown until the first complete slice exists.
- A slice with few business rules can end with an almost empty domain and use cases that only delegate. Exploration mostly forwards reads to `DatabaseDriver`. Reviews have to accept thin slices and not ask to fill the layers.
- The slice boundaries are set before the features exist. Moving one later means moving files and imports between slices.
- Every slice edits the composition root, so parallel pull requests conflict there and need a rebase.
- Until DBV-41 merges, two layouts coexist and only reviews enforce the rules. DBV-41 moves most files, so it cannot share a wave with another ticket, and every open pull request rebases over it.
- The risk gate still relies on paths. Authentication or encryption code written inside another slice escapes it.
- Three rules of the Grace talents are not followed as written. Use cases live in `application/commands/` and `application/queries/`, where the use case talent names `application/use-cases/`. A slice calls the use cases of another slice directly, with no event between them. A query may load through a repository port, where the CQRS talent asks every query for a dedicated read path. Grace reviews report the first as information and the other two as warnings.

### Follow-up
- DBV-41 (implementation agent, plan approved by the maintainer): move the existing code, add the architecture test and choose its tool, update the layout line of `AGENTS.md`.
- DBV-41 also places what this ADR does not name: `src/server/spa.ts`, `src/server/testing/`, and whether Drizzle table definitions stay in `db/schema.ts` or move next to the repositories of each slice.
- ADR-0010 gets a follow-up line that points to the new paths.
- Maintainer: record the three departures from the talents as exceptions in Grace, or change the rules above, so that reviews stop reporting them on every ticket.

## Links
- ADR-0004, ADR-0005, ADR-0009, ADR-0010
- [Stack](../architecture/stack.md)
- [Parallel delivery](../development/parallel-delivery.md)
- [Risk gate](../development/workflow.md#risk-gate)
- Ticket DBV-41 on the maintainer's board
