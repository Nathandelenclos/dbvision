# ADR-0003: Integrate parallel pull requests through a merge queue

Date: 2026-12-04

## Status
Superseded by ADR-0008 (Nathan Delenclos, maintainer, 2026-12-04)

## Context and problem

Up to four agents open pull requests in parallel, and they merge automatically (ADR-0001). Two PRs can each pass CI against an older `main` and still break `main` once both are merged. Every merge to `main` can also publish a release (ADR-0002), so a broken `main` breaks a release.

The repository belongs to a personal GitHub account. GitHub offers merge queues to organization-owned repositories, not to personal ones.

## Decision criteria

1. `main` stays green while several PRs merge concurrently.
2. No manual rebase to land a PR.
3. CI fits within 20 concurrent jobs, the free plan limit.
4. Low migration cost.

## Considered options

### A. Required checks only, branches may be behind `main`
- No migration (criterion 4), no extra CI runs (criterion 3).
- Fails criterion 1: combined changes are never tested before landing.

### B. Require branches to be up to date, with auto-merge
- Meets criterion 1: each PR is tested on the latest `main`.
- Each merge makes every other open PR outdated. They rebase and rerun CI one after the other, so PRs land serially and CI runs pile up (criteria 2, 3).

### C. Move the repository to a GitHub organization and use the merge queue
- The queue tests each PR on top of the PRs ahead of it and merges in order (criteria 1, 2).
- CI must also run on the `merge_group` event.
- Moving the repository is a one-time step. GitHub redirects the old URL.

## Decision

Option C. It is the only option that keeps `main` green without serial rebases. The one-time transfer cost is acceptable before the first release.

## Consequences

### Positive
- `main` stays green with concurrent auto-merged PRs.
- An organization gives the open source project its own identity and image namespace.

### Negative
- Repository transfer: the canonical URL and the container namespace change (`ghcr.io/<org>/dbvision`). Docs and badges must use the new paths.
- The queue adds latency: a PR waits for the PRs ahead of it.
- CI runs once on the PR and once in the queue.

### Follow-up
- Maintainer: during the transfer, confirm the merge queue is offered for a public repository of a free organization, and that the chosen organization name is available.

## Links
- [Parallel delivery](../development/parallel-delivery.md)
- ADR-0001, ADR-0002
