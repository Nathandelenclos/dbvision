# ADR-0008: Require up-to-date branches with auto-merge

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, maintainer, 2026-12-04)

Supersedes ADR-0003.

## Context and problem

ADR-0003 chose a merge queue and planned to move the repository to a GitHub organization, because GitHub offers merge queues to organization-owned repositories only. The maintainer decided to keep the repository under the personal account `Nathandelenclos` and to make it public. Without an organization there is no merge queue, so ADR-0003 cannot be applied.

The problem it solved remains: up to four agents open pull requests in parallel and merge automatically (ADR-0001). Two PRs can each pass CI against an older `main` and still break `main` once both are merged, and every merge to `main` can publish a release (ADR-0002).

Out of scope: moving to an organization later. That would be a new ADR.

## Decision criteria

Same criteria as ADR-0003, with the organization ruled out:

1. `main` stays green while several PRs merge concurrently.
2. No manual rebase to land a PR.
3. CI fits within 20 concurrent jobs, the free plan limit.
4. Works on a repository owned by a personal account.

## Considered options

### A. Required checks only, branches may be behind `main`
- Works on a personal repository (criterion 4), no extra CI runs (criterion 3), no rebase (criterion 2).
- Fails criterion 1: combined changes are never tested before landing.

### B. Require branches to be up to date, with auto-merge
- Branch protection requires the `gate` check to pass on a branch that contains the latest `main`. Auto-merge lands the PR as soon as that holds.
- Meets criteria 1 and 4: each PR is tested on top of the latest `main`, and the feature is available on personal repositories.
- Each merge makes every other open PR outdated. A workflow rebases outdated PRs that have auto-merge enabled, so no one rebases by hand (criterion 2). PRs land one after the other.
- Each rebase reruns CI on that PR. With at most four agents, that is at most three extra runs per merge, within criterion 3.

## Decision

Option B. It is the only option that keeps `main` green on a personal repository. The cost is serial merging and extra CI runs, bounded by the four-agent limit.

## Consequences

### Positive
- `main` stays green with concurrent auto-merged PRs.
- No repository transfer: the URL stays `github.com/Nathandelenclos/dbvision` and the image is `ghcr.io/nathandelenclos/dbvision`.
- CI runs on `pull_request` and `push` only, no `merge_group` event.

### Negative
- PRs land serially: a PR waits for its rebase and a new CI run after each merge ahead of it.
- Extra CI runs: up to three per merge with four agents.
- A rebase that conflicts stops auto-merge until `autofix` or the maintainer resolves it.
- ADR-0002 refers to the merge queue as the only way into `main`. Read it as "pull requests through branch protection".

### Follow-up
- Branch protection on `main`: required checks with "Require branches to be up to date before merging", squash merge only, auto-merge allowed, branches deleted after merge.
- Lot B: a workflow that rebases open PRs with auto-merge enabled when `main` moves (`gh pr update-branch --rebase`).

## Links
- Supersedes [ADR-0003](0003-integrate-parallel-pull-requests-through-a-merge-queue.md)
- [ADR-0001](0001-merge-pull-requests-autonomously-behind-a-risk-gate.md), [ADR-0002](0002-release-continuously-with-git-cliff-and-ai-written-notes.md)
- [Parallel delivery](../development/parallel-delivery.md)
