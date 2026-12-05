# Connect Claude Code and Codex to DBVision

DBVision serves an MCP server so AI clients can read the schema and, depending on your settings, the data of your saved connections. This guide shows how to turn it on and add it to Claude Code and Codex.

## Before you start

- Set `BETTER_AUTH_URL` to the public origin of your instance, for example `https://dbvision.example.com`. Use scheme and host only, with no path. It must be the address your AI client reaches, also behind a reverse proxy. HTTPS is required, except on `localhost` and loopback addresses. See [Configuration](../../README.md#configuration).
- Restart DBVision after you set it. At startup, DBVision logs `BETTER_AUTH_URL is unset. OAuth for MCP is disabled.` when the variable is missing. Without it, the MCP endpoint and the OAuth discovery routes are not served.
- Create an account on the instance. Sign-up is open until the first account exists, then only when `DBVISION_ALLOW_SIGNUP=true`.

The MCP URL is `<BETTER_AUTH_URL>/mcp`. For a local instance started with `BETTER_AUTH_URL=http://localhost:3000`, it is `http://localhost:3000/mcp`.

The endpoint speaks stateless Streamable HTTP and accepts `POST` only. Any other method gets `405` with `Allow: POST`.

## Add the server to Claude Code

```sh
claude mcp add --transport http dbvision https://dbvision.example.com/mcp
```

By default, Claude Code stores the server for you in the current project. Add `--scope user` to use it in every project, or `--scope project` to share it through the project's `.mcp.json`.

Then sign in. Run `claude mcp login dbvision`, or open `/mcp` inside Claude Code and choose the server. [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)

## Add the server to Codex

```sh
codex mcp add dbvision --url https://dbvision.example.com/mcp
codex mcp login dbvision
```

`codex mcp add` writes this entry to `~/.codex/config.toml`. You can also edit the file directly.

```toml
[mcp_servers.dbvision]
url = "https://dbvision.example.com/mcp"
```

Add `--no-browser` to `codex mcp login` to paste the callback instead of opening a browser.

## First connection

1. The client calls `POST /mcp` without a token and gets `401`. It reads the OAuth metadata from `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`.
2. The client registers itself. DBVision supports Client ID Metadata Documents and dynamic client registration ([ADR-0016](../adr/0016-allow-public-dynamic-registration-for-mcp.md)).
3. Your browser opens the DBVision sign-in page. Sign in with your DBVision account.
4. The consent page shows the client name, its redirect address, the permissions it requests and the connections it can read. Approve it to finish.
5. The client gets an access token for `<BETTER_AUTH_URL>/mcp` and calls the tools.

Check client names and redirect addresses before you approve. A client chooses its own name when it registers dynamically.

## What the tools return

The tools act on the saved connections of the account that approved the client.

| Tool | Purpose |
| --- | --- |
| `list_connections` | Lists the saved connections: id, name and engine. |
| `list_tables` | Lists tables and views of a connection, optionally for one schema. |
| `describe_table` | Returns the columns, primary key, indexes and foreign keys of a table or view. |
| `sample_rows` | Reads the first rows of a table or view. |
| `run_query` | Runs one read-only SQL statement and returns up to 100 rows. |

Each connection has an **AI data mode**, set in the connection form. It limits what AI clients receive, and it applies to the MCP server as well as to the built-in AI features. DBVision reads the mode on every call, so a change takes effect at once.

| Mode | `sample_rows` | `run_query` |
| --- | --- | --- |
| Schema only (default) | Refused with `data-mode-forbids-rows`. | Columns, row count and the truncated flag. No row values. |
| Sample rows | Up to 20 rows. | Up to 20 rows. The result is marked truncated when there are more. |
| Query results | Up to 20 rows. | All returned rows, up to 100. |

Schema tools (`list_connections`, `list_tables`, `describe_table`) work in every mode. Row payloads are also capped at 64 KiB, and the result is marked truncated when the cap cuts it.

## Revoke access

DBVision has no screen to list or revoke MCP clients yet. DBV-18 plans one. Until then:

- Remove the server from the client. Run `claude mcp logout dbvision` then `claude mcp remove dbvision`, or `codex mcp logout dbvision` then `codex mcp remove dbvision`. This clears the tokens stored on your machine. It does not tell DBVision to invalidate them.
- Set a connection to **Schema only** to stop row values at once, or delete the connection.
- To end all access, set a new `BETTER_AUTH_SECRET`, stop DBVision, delete the `jwks` rows and start it again. This signs out every user and invalidates issued access tokens. The steps are in [Configuration](../../README.md#configuration).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `401` on `POST /mcp` | Expected before sign-in. If sign-in never completes, check that `BETTER_AUTH_URL` is exactly the address the client uses: tokens are bound to `<BETTER_AUTH_URL>/mcp`. |
| `405` on `GET /mcp` | Expected. The server has no session stream, so only `POST` works. Use a client that supports Streamable HTTP. |
| `403` with `Forbidden` | The `Host` header does not match the host of `BETTER_AUTH_URL`, or an `Origin` header differs from it. Make the reverse proxy pass the public host unchanged. |
| The client cannot find `/mcp` or the OAuth metadata | `BETTER_AUTH_URL` is unset, so DBVision serves neither. Set it and restart. |
| Startup fails with `BETTER_AUTH_URL must be an origin...` | The value has a path, query, fragment or credentials. Use scheme and host only. |
| Client registration fails with `429` | Dynamic registration allows five requests per minute for the whole instance. Wait for the `Retry-After` delay. |
| Token requests fail with a server error after you changed `BETTER_AUTH_SECRET` | The `jwks` table still holds a key encrypted with the old secret. Stop DBVision, delete the rows, start it again, then sign in again from the client. See [Configuration](../../README.md#configuration). |
| `data-mode-forbids-rows` | The connection is set to Schema only. Change its AI data mode if you accept sharing rows. |
| `connection-not-found` | The connection id does not exist or belongs to another account. Call `list_connections` again. |
