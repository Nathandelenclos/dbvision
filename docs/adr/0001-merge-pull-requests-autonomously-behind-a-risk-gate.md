# ADR-0001: Merge pull requests autonomously behind a risk gate

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, maintainer, 2026-12-04)

## Context and problem

DBVision has a single maintainer. Coding agents write most of the code, and up to four of them work in parallel (see [parallel delivery](../development/parallel-delivery.md)). If the maintainer reviews and merges every pull request, that review becomes the bottleneck of the project.

Constraints:

- The repository is public. Pull requests from forks and comments from anyone can reach the automation, which exposes it to prompt injection.
- The product stores database credentials and LLM keys, and runs schema migrations on self-hosted instances. A wrong change there can leak secrets or destroy user data.

Out of scope: who approves plans and ADRs. The maintainer keeps that role.

## Decision criteria

1. No change to security-sensitive or data-destroying code reaches `main` without the maintainer.
2. Untrusted contributions cannot trigger privileged automation.
3. A routine pull request merges without waiting for the maintainer.
4. Running cost stays within the maintainer's Claude subscription.

## Considered options

### A. The maintainer reviews and merges every pull request

- Meets criteria 1 and 2.
- Fails criterion 3: every PR waits for the maintainer, which caps parallel work.

### B. AI review, fixes and merge for every pull request

- Meets criteria 3 and 4.
- Fails criterion 1: auth, encryption and migration changes would merge on an AI review alone.
- Fails criterion 2 unless fork PRs are excluded.

### C. AI review, fixes and merge, behind a risk gate, excluding forks

- An `ai-review` job reviews each PR, an `autofix` workflow fixes failures and blocking comments, and auto-merge merges once required checks pass.
- A `risk-gate` check fails on sensitive paths, migrations, test or release configuration and breaking changes, unless the maintainer adds `human-approved`.
- Fork PRs get a restricted review and are merged by the maintainer.
- After 3 failed fix attempts, the PR is escalated with `needs-human`.

## Decision

Option C. It is the only option that meets criteria 1 to 3 together. Criterion 4 holds because the review and fix steps authenticate with the maintainer's subscription token.

## Consequences

### Positive
- Routine PRs merge without the maintainer; parallel agents are not throttled by human review.
- The maintainer's attention goes to plans, ADRs and escalations.

### Negative
- An AI review can miss defects a human would catch. Test quality gates carry more weight: no deleted or skipped tests, a diff coverage threshold.
- Review and fix runs consume the subscription quota shared with the implementation agents.
- The risk-gate path list must be kept in sync with the code layout. A sensitive module outside the list would merge unattended.
- The `autofix` agent gets write access to branches; its permissions must stay narrow (no `.github/**`, no test configuration).

### Follow-up
- Maintainer: track reverts of auto-merged PRs and escalation rates. Revisit this ADR if reverts become frequent.
- Review the risk-gate path list whenever a new security-sensitive module is added.

## Links
- [Delivery workflow](../development/workflow.md)
- `anthropics/claude-code-action` security notes: fork PRs are skipped by default, and authors without write access are restricted.
