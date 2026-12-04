# ADR-0002: Release continuously with git-cliff and AI-written notes

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, maintainer, 2026-12-04)

## Context and problem

DBVision is open source and self-hosted. Users install it from releases, so a release is the delivery: there is no environment operated by the project. The goal is continuous delivery with no human step after merge.

Self-hosters read release notes to decide whether to upgrade and how. Notes generated from commit titles alone are accurate but terse, and they do not explain migrations or breaking changes.

Constraint: `main` is protected and fed only through the merge queue (ADR-0003). A release process that commits on `main` would need a bypass.

## Decision criteria

1. No human step between merge and published release.
2. Version and notes are derived from history, never edited by hand.
3. Notes tell self-hosters what changed and what to do when upgrading.
4. Nothing commits on `main` outside the merge queue.
5. One release tool.

## Considered options

### A. semantic-release
- Publishes directly on merge (criteria 1, 2).
- Notes are commit titles grouped by type (criterion 3 weak).
- Its changelog and git plugins commit on `main` when enabled; they can be left off.

### B. release-please
- Opens a release PR that holds the version and `CHANGELOG.md`. Merging it publishes.
- The release PR is a human gate by design; auto-merging it works but adds a commit on `main` per release (criterion 4).

### C. git-cliff, plus an AI-written summary
- `git cliff --bumped-version` computes the version; `git cliff --unreleased` renders the notes (criteria 1, 2).
- An AI step adds a summary and upgrade notes above the unchanged generated list (criterion 3).
- Notes live in GitHub Releases only; nothing is committed (criterion 4).
- The maintainer already uses git-cliff on another project.

## Decision

Option C. It meets all five criteria. The AI text is bounded: the generated commit list stays verbatim, every referenced PR must belong to the release range, and a failed AI step falls back to the raw notes without blocking the release.

## Consequences

### Positive
- Every releasable merge produces a release with readable notes, without a human.
- No release commits on `main`, so the merge queue stays the only way in.

### Negative
- git-cliff computes the version and renders notes, but unlike semantic-release it does not tag or publish. The project maintains a release workflow that chains standard actions for that (listed in [Releases](../development/releases.md)).
- The AI summary can still misdescribe a change within the allowed range. It is not reviewed before publication.
- One release per releasable merge produces many small versions.

### Follow-up
- Maintainer: read the first releases' AI notes against their PRs. If they mislead, publish raw notes only until the prompt is fixed.

## Links
- [Releases](../development/releases.md)
- [git-cliff: bump version](https://git-cliff.org/docs/usage/bump-version)
