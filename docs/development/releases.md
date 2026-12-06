# Releases

DBVision is self-hosted. A release is a GitHub Release plus a signed container image that anyone can install. There is no staging or production environment run by the project.

## Versioning

- Semantic Versioning derived from Conventional Commits: `fix` bumps the patch, `feat` the minor, `!` or `BREAKING CHANGE:` the major.
- The first release is `1.0.0`: the v1 scope (explorer, MCP server, AI features) ships with it. Semantic Versioning applies from there, so a breaking change is always a major version.
- A tag is immutable. A bad release is fixed by the next version, never by moving a tag.
- Commits typed `docs`, `test`, `refactor`, `chore`, `build`, `ci` or `style` alone do not produce a release.

## Pipeline

On every push to `main`, once CI is green:

1. `git cliff --bumped-version` computes the next version. No releasable commit: stop.
2. The image is built once for `linux/amd64` and `linux/arm64`, then verified (see below). The released image is exactly the verified one, referenced by digest.
3. `git cliff --unreleased --tag <version>` generates the raw release notes from commit history.
4. An AI step rewrites the notes for readers (see below).
5. The tag and the GitHub Release are created. The image is pushed to GHCR with tags `X.Y.Z`, `X.Y`, `X` and `latest`, plus an SBOM, a build provenance attestation and a cosign signature. `compose.yaml` is attached to the release.

Every step uses standard tooling, with no homemade versioning or publishing script: `orhun/git-cliff-action`, `docker/build-push-action` (SBOM included), `actions/attest-build-provenance`, `sigstore/cosign-installer` and `gh release create`.

There is no committed `CHANGELOG.md`: the history lives in GitHub Releases, so no bot commits on `main`.

The maintainer enables publishing by setting the repository variable `RELEASES_ENABLED` to `true`. Setting it to anything else stops a run in progress before it pushes the image or creates the release. GitHub creates the GHCR package as private on the first push. Set its visibility to Public, then rerun the failed jobs so the workflow can confirm anonymous access before creating the first GitHub Release. [GitHub package visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility#configuring-visibility-of-packages-for-your-personal-account)

## AI release notes

git-cliff output is accurate but terse. A `claude-code-action` step adds, above the generated list:

- a short summary of what changed for users;
- upgrade notes: breaking changes, migrations, new required settings.

Inputs: the git-cliff output, and the titles and bodies of the PRs in the range. Guardrails:

- the generated commit list stays below the summary, unchanged;
- every `#number` in the AI text must belong to the release range, otherwise the AI text is dropped;
- if the AI step fails or times out, the release ships with the raw notes. AI never blocks a release.

## Pre-release verification

This replaces a staging environment:

- **Smoke test.** Run the image, wait for the health check, then check OAuth discovery, an MCP `initialize` call, and a Playwright smoke run.
- **Image scan.** Trivy scans each architecture and fails on any HIGH or CRITICAL vulnerability, fixed or not. A finding with no fix that is not exploitable in DBVision may be listed in `.github/trivy-image-ignore`, one ID per line, preceded by `# YYYY-MM-DD: justification`; the pull request reviews it. CI fails when the review is older than 90 days or when a fix exists. The scan reruns every week.
- **Upgrade test.** Start the previous release with seeded data, stop it, start the candidate on the same volume. Migrations must pass and the data must stay readable.
- **Rollback test.** Start the previous release again on the migrated volume. It must start and serve reads.

## Migrations

The data cannot be rolled back, so migrations are expand then contract:

1. add the new schema elements, compatible with the previous release;
2. ship the code that uses them;
3. remove the old elements in a later release.

A destructive change never ships in the same release as the code that depends on it. The rollback test enforces this.

## Installing

Pin a version in production; `latest` is a convenience alias.

```sh
docker run -d -p 3000:3000 -v dbvision-data:/data ghcr.io/nathandelenclos/dbvision:1.0.0
```

The encryption master key is generated on first start and stored in the data volume, unless `DBVISION_MASTER_KEY` is set. Setting it is recommended, so that a copy of the volume alone does not expose stored secrets.

## Rolling back

Run the previous version on the same volume. The rollback test guarantees it starts. Then ship a fix as the next patch version.
