# AGENTS.md

Instructions for coding agents (Claude Code, Codex) working on DBVision. Human contributors: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Project

DBVision is a self-hosted tool to explore any database: schema, data and SQL. It exposes an MCP server with OAuth 2.1 for external AI clients, and offers built-in AI features (chat, natural language to SQL, generated charts) with the user's own LLM key. Released as a container image under Apache-2.0.

## Workflow

Read [docs/development/workflow.md](docs/development/workflow.md) before starting a ticket and follow its gates:

1. Write the plan as the first comment on the ticket. Do not write code before the maintainer approves it.
2. Write an ADR when the plan calls for one ([docs/adr/README.md](docs/adr/README.md)). Only the maintainer accepts it.
3. Implement in your own git worktree, on a short-lived branch from `main`.
4. Before the PR: tests green, Grace validation recorded, diff checked against the plan.
5. Open the PR with a Conventional Commits title, then enable auto-merge (`gh pr merge --auto --squash`).

Skills for these steps live in `.agents/skills/` (`.claude/skills` links to the same folder):

- [dbv-ticket](.agents/skills/dbv-ticket/SKILL.md): read the ticket, prepare Grace, post the plan, stop until approval.
- [dbv-adr](.agents/skills/dbv-adr/SKILL.md): write a `Proposed` ADR and update the index.
- [dbv-ship](.agents/skills/dbv-ship/SKILL.md): tests, Grace review, diff against the plan, PR from the [template](.github/pull_request_template.md), auto-merge.

Board commands (`kaneo`) read `KANEO_PROFILE` and `KANEO_WORKSPACE` from `mise.toml`. Never run `kaneo profile use`.

## Rules

- English for everything committed: code, docs, ADRs, commit messages, PRs, issues, release notes.
- Pick the technology best suited to the need, not the maintainer's usual stack. Record durable choices in an ADR.
- Code follows ADR-0011: vertical slices with Clean Architecture inside each (domain, application commands and queries, infrastructure, http), ports and adapters, CQRS only where reads and writes differ. Designate the matching Grace talents.
- Write tests with the code, first when possible. Every new function, route and component is covered.
- Never weaken tests: no deleted test, no `.skip` or `.only`, no lowered threshold.
- No new dependency, migration, CI change or environment file change unless the approved plan says so.
- Changes hitting the [risk gate](docs/development/workflow.md#risk-gate) need the maintainer's `human-approved` label. Say so in the plan.
- Parallelism: up to 4 implementation agents at once, each in its own git worktree. Testcontainers and end-to-end suites run only in CI; locally, run targeted tests only.
- Never commit, print or log secrets, including in test fixtures.
- Rebase on `main`; never merge `main` into a branch. Force-push only your own branch, with `--force-with-lease`.

## Grace

Maintainer agents get architecture and code conventions from the Grace MCP server:

- before code: `grace_prepare_task` with the talents the ticket touches;
- before the PR: `grace_review`, then `grace_record_validation`.

Grace rules take precedence over conventions inferred from the code.

## Commands

Node version in `.node-version`, pnpm version in `package.json` (`packageManager`).

- `pnpm install`: install dependencies.
- `pnpm dev`: API on port 3000 and Vite client on port 5173 (proxies `/api`), both reloading on change.
- `pnpm test`: all Vitest tests except integration tests. Target one file with `pnpm test src/server/app.test.ts`, one project with `pnpm test --project server` or `--project client`.
- `pnpm test:integration`: `*.integration.test.ts` against real databases started with Testcontainers (needs Docker). CI runs every engine; locally, run one with `pnpm test:integration -t postgres`.
- `docker compose up -d`: seeded sample databases for development, see [CONTRIBUTING.md](CONTRIBUTING.md#sample-databases).
- `pnpm typecheck`: TypeScript, no emit.
- `pnpm lint`: Biome lint and format check. `pnpm exec biome check --write .` fixes what it can.
- Lint with `./node_modules/.bin/biome ci <paths>` and check the exit code; `pnpm exec biome` can crash and condensed output may hide it.
- `pnpm build` then `pnpm start`: production build of the client, served by the API.

The server runs TypeScript directly through Node's type stripping: use erasable syntax only (no `enum`, no parameter properties, no `namespace`) and import local files with their `.ts` extension.

Layout: server slices live in `src/server/<slice>/`, with driver adapters in `target-databases/infrastructure/<engine>/`. The client uses `src/client/features/<slice>/`, with TanStack Router files in `src/client/routes/`. Tests sit next to the code they cover, as `*.test.ts` or `*.test.tsx`.

## Docs

- [Delivery workflow](docs/development/workflow.md)
- [Parallel delivery](docs/development/parallel-delivery.md)
- [Releases](docs/development/releases.md)
- [Architecture decision records](docs/adr/README.md)
