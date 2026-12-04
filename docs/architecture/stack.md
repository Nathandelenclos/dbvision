# Stack

The technical stack of DBVision and the reason for each choice. Choices that are costly to undo have an ADR. The others are listed here and can change with a pull request that updates this page.

## Hypotheses

- Self-hosted: each installation is one container run by its owner. The project operates no hosted service.
- Simple multi-user: several users per installation, each with their own account.
- Read-only by default on target databases.

Out of scope:

- Multi-tenant SaaS.
- Writing to target databases.

## Decisions with an ADR

| Area | Choice | ADR |
| --- | --- | --- |
| Runtime and app shape | One Node.js process, a Hono API serving a React SPA built with Vite, one container | [ADR-0004](../adr/0004-run-one-typescript-process-with-a-hono-api-and-a-react-spa.md) |
| Metadata store | SQLite on the data volume, through Drizzle, migrations at startup | [ADR-0005](../adr/0005-store-application-metadata-in-sqlite-through-drizzle.md) |
| Auth and MCP | Better Auth with `@better-auth/mcp`, official MCP SDK at `POST /mcp` | [ADR-0006](../adr/0006-serve-mcp-with-the-official-sdk-behind-better-auth.md) |
| AI charts | zod-validated spec rendered with ECharts | [ADR-0007](../adr/0007-render-llm-charts-from-a-validated-spec-with-echarts.md) |
| Code organization | Vertical slices with clean architecture inside each, ports and adapters, CQRS where reads and writes differ | [ADR-0011](../adr/0011-organize-code-in-vertical-slices-with-clean-architecture.md) |

## Other choices

| Area | Choice | Reason |
| --- | --- | --- |
| Routing and server state | TanStack Router and TanStack Query | Type-safe routes and search params, and cache and refetch handling for API data. |
| Data grid | TanStack Table and TanStack Virtual | Headless, so it renders with our components, and virtualized for large result sets. AG Grid was rejected because key features need its commercial edition. |
| UI components | shadcn/ui | Components copied into the repository, so the project owns and adapts them. |
| SQL editor | CodeMirror 6 | Modular, with a SQL language package and a small bundle. Monaco was rejected for its bundle weight. |
| Schema diagrams | React Flow with ELK.js | React Flow draws the tables and relations, ELK.js computes the layout. |
| LLM calls | AI SDK | One API for several providers with the user's own key, and typed tool parts in the chat stream to render generated UI. |
| Database access | Native drivers behind a `DatabaseDriver` port | v1: `pg`, `mysql2`, `better-sqlite3`, `mssql`. v2: ClickHouse, DuckDB (including CSV and Parquet files), MongoDB, Oracle. Port design: [ADR-0010](../adr/0010-access-target-databases-through-a-driver-port.md). |
| Unit and integration tests | Vitest | Shares the Vite configuration and runs TypeScript without a separate build. |
| Database integration tests | Testcontainers | Real database engines in containers, one per supported driver. Runs in CI only. |
| End-to-end tests | Playwright | Drives the built SPA in real browsers. Runs in CI only. |
| Package manager | pnpm | A shared content-addressed store for installs, and a strict `node_modules` that catches undeclared dependencies. |
| Lint and format | Biome | One tool and one configuration for linting and formatting. |
