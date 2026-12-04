<img src="assets/icon.svg" width="64" height="64" alt="">

# DBVision

Explore any database from your browser: schema, data and SQL. Let AI clients connect through an MCP server with OAuth, and use built-in AI features (chat with your data, natural language to SQL, generated charts) with your own LLM key.

Status: early development, nothing released yet.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DBVISION_DATA_DIR` | `./data` | Directory holding the SQLite metadata database and the generated auth secret. Mount it on a local volume. |
| `BETTER_AUTH_SECRET` | generated | Secret that signs sessions, at least 32 characters. When unset, DBVision generates one on first start and stores it in `<DBVISION_DATA_DIR>/auth-secret` (mode 0600). |
| `DBVISION_ALLOW_SIGNUP` | `false` | Sign-up is open until the first account exists. Set `true` to let more people create an account. |
| `PORT` | `3000` | HTTP port. |

To rotate the auth secret, or to sign every user out after a leak, set a new `BETTER_AUTH_SECRET` (or delete `auth-secret`) and restart. All existing sessions end.

## Documentation

- [Contributing](CONTRIBUTING.md)
- [Delivery workflow](docs/development/workflow.md)
- [Releases](docs/development/releases.md)
- [Stack](docs/architecture/stack.md)
- [Architecture decision records](docs/adr/README.md)

## License

Apache License 2.0.
