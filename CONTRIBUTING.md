# Contributing to DBVision

Thanks for your interest. DBVision is maintained by one person with the help of coding agents, so the process below is strict about scope and tests.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Issues

Open issues with the [bug](.github/ISSUE_TEMPLATE/bug.yml) or [feature](.github/ISSUE_TEMPLATE/feature.yml) form.

- **Bug:** current behaviour, expected behaviour, numbered steps to reproduce, version and database engine.
- **Feature:** the problem to solve first, then measurable acceptance criteria and what is out of scope.
- One issue, one problem.
- Security issues: do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## Pull requests

1. Open or pick an issue first, and wait for the maintainer to agree on the approach.
2. Keep the PR small: one change, about 400 changed lines at most.
3. Write tests with the code. Every new function, route and component is covered.
4. Title in [Conventional Commits](https://www.conventionalcommits.org/) format, for example `feat: add MySQL adapter`. It becomes the squash commit and drives the version.
5. Fill in the [pull request template](.github/pull_request_template.md) and reference the issue: `Closes #123`.

PRs from forks get an automated review. They are never merged automatically: the maintainer reviews and merges them.

## Development

You need the Node version in `.node-version` and the pnpm version pinned in `package.json` (`packageManager`).

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm test
pnpm typecheck
pnpm lint
```

### Git hooks

`pnpm install` installs Git hooks with [lefthook](https://lefthook.dev) (`lefthook.yml`):

- pre-commit: Biome checks and fixes the staged files, and [gitleaks](https://github.com/gitleaks/gitleaks) scans them for secrets. Install gitleaks to get that scan; without it the hook prints a warning and the commit goes through unscanned.
- commit-msg: [commitlint](https://commitlint.js.org) checks the message against Conventional Commits (`commitlint.config.ts`).

### Sample databases

`compose.yaml` starts PostgreSQL, MySQL and SQL Server, each seeded with the same small shop database from `dev/seed` (customers, products, categories, orders, order items and an `order_totals` view):

```sh
docker compose up -d     # SQL Server takes about a minute to load its seed
docker compose down -v   # stop and delete the data
```

| Engine | Connection string |
| --- | --- |
| PostgreSQL | `postgresql://dbvision:dbvision-dev-only@127.0.0.1:5432/shop` |
| MySQL | `mysql://dbvision:dbvision-dev-only@127.0.0.1:3306/shop` |
| SQL Server | `Server=127.0.0.1,1433;Database=shop;User Id=sa;Password=DBVision-dev-0nly;Encrypt=false` |

These passwords are development-only values for containers that listen on 127.0.0.1. They are not secrets; never reuse them.

The SQL Server connection string uses the administrator login for setting up the sample database. To add it to DBVision, [create a reader login](README.md#sql-server-connections) in the `shop` database.

Integration tests start the same databases with Testcontainers and need Docker. CI runs them for every engine. Locally, run one engine at a time, for example `pnpm test:integration -t postgres`.

The commands and code conventions are listed in [AGENTS.md](AGENTS.md#commands). The full workflow is described in [docs/development/workflow.md](docs/development/workflow.md), and significant decisions in [docs/adr](docs/adr/README.md).

### Public documentation site

The public landing page and documentation live in `site/` (Next.js static export + Fumadocs, independent of the root `pnpm` workspace):

```sh
npm --prefix site ci
npm --prefix site run dev
npm --prefix site run build
npm --prefix site test
```

## License

By contributing, you agree that your contributions are licensed under the Apache License 2.0, like the rest of the project.
