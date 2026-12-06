# Architecture decision records

One file per durable decision that is costly to undo: `docs/adr/NNNN-title-in-kebab-case.md`, numbered in order. Choices that are cheap to replace are listed in [Stack](../architecture/stack.md).

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-merge-pull-requests-autonomously-behind-a-risk-gate.md) | Merge pull requests autonomously behind a risk gate | Accepted |
| [0002](0002-release-continuously-with-git-cliff-and-ai-written-notes.md) | Release continuously with git-cliff and AI-written notes | Accepted |
| [0003](0003-integrate-parallel-pull-requests-through-a-merge-queue.md) | Integrate parallel pull requests through a merge queue | Superseded by 0008 |
| [0004](0004-run-one-typescript-process-with-a-hono-api-and-a-react-spa.md) | Run one TypeScript process with a Hono API and a React SPA | Accepted |
| [0005](0005-store-application-metadata-in-sqlite-through-drizzle.md) | Store application metadata in SQLite through Drizzle | Accepted |
| [0006](0006-serve-mcp-with-the-official-sdk-behind-better-auth.md) | Serve MCP with the official SDK behind Better Auth | Accepted |
| [0007](0007-render-llm-charts-from-a-validated-spec-with-echarts.md) | Render LLM charts from a validated spec with ECharts | Accepted |
| [0008](0008-require-up-to-date-branches-with-auto-merge.md) | Require up-to-date branches with auto-merge | Accepted |
| [0009](0009-encrypt-stored-secrets-with-aes-256-gcm.md) | Encrypt stored secrets with AES-256-GCM | Accepted |
| [0010](0010-access-target-databases-through-a-driver-port.md) | Access target databases through a driver port | Accepted |
| [0011](0011-organize-code-in-vertical-slices-with-clean-architecture.md) | Organize code in vertical slices with clean architecture | Accepted |
| [0012](0012-restrict-sqlite-connections-to-files-under-one-directory.md) | Restrict SQLite connections to files under one directory | Accepted |
| [0013](0013-keep-sql-server-read-only-by-refusing-logins-that-can-write.md) | Keep SQL Server read-only by refusing logins that can write | Accepted |
| [0014](0014-route-target-database-executions-through-an-audited-driver.md) | Route target database executions through an audited driver | Accepted |
| [0015](0015-rotate-and-revoke-the-master-key.md) | Rotate and revoke the master key | Accepted |
| [0016](0016-allow-public-dynamic-registration-for-mcp.md) | Allow public dynamic registration for MCP | Accepted |
| [0017](0017-enforce-mcp-client-access-with-a-per-request-grant.md) | Enforce MCP client access with a per-request grant | Accepted |
| [0018](0018-build-the-client-as-a-console-style-workbench.md) | Build the client as a Console-style workbench | Accepted |
| [0019](0019-run-the-public-demo-as-a-read-only-shared-account-enforced-by-the-server.md) | Run the public demo as a read-only shared account enforced by the server | Proposed |

## Lifecycle

- `Proposed`: written by an agent or a contributor, open for discussion.
- `Accepted`: a maintainer confirmed the decision. Record who and when.
- `Superseded by ADR-NNNN`: a later ADR made another decision. The new ADR says `Supersedes: ADR-NNNN`.
- `Deprecated`: the subject no longer exists.

An accepted ADR is never rewritten. Only clearly wrong, non-semantic metadata may be fixed. Any change of decision is a new ADR.

## Writing rules

- One decision per ADR, stated as an action in the title.
- State the problem before the options, and the criteria before the comparison.
- List only options that were really considered, with the same grid for each.
- Consequences include costs and risks, not only gains.
- Mark unknown figures as unknown. Do not backdate.

## Template

```md
# ADR-NNNN: <decision stated as an action>

Date: YYYY-MM-DD

## Status
Proposed | Accepted (<who>, <date>) | Deprecated | Superseded by ADR-NNNN

## Context and problem
<observed state, problem, constraints, out of scope>

## Decision criteria
<ordered, verifiable criteria, defined before the comparison>

## Considered options
### <option>
<description, pros, cons, risks, evidence>

## Decision
<chosen option and reasons tied to the criteria>

## Consequences
### Positive
### Negative
### Follow-up

## Links
```
