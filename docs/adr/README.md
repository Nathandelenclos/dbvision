# Architecture decision records

One file per durable decision that is costly to undo: `docs/adr/NNNN-title-in-kebab-case.md`, numbered in order.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-merge-pull-requests-autonomously-behind-a-risk-gate.md) | Merge pull requests autonomously behind a risk gate | Accepted |
| [0002](0002-release-continuously-with-git-cliff-and-ai-written-notes.md) | Release continuously with git-cliff and AI-written notes | Accepted |
| [0003](0003-integrate-parallel-pull-requests-through-a-merge-queue.md) | Integrate parallel pull requests through a merge queue | Accepted |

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
