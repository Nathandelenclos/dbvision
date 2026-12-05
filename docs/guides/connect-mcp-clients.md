# Connect Claude Code and Codex to DBVision

Claude Code and Codex can use DBVision's remote MCP server to inspect your saved databases. Each connection's AI data mode controls whether the client receives row values.

## Before you start

- Set `BETTER_AUTH_URL` to the origin that your client and browser use, for example `https://dbvision.example.com` or `http://localhost:3000` for local use. Include the port if needed and omit paths, credentials, query strings and fragments. Use HTTPS outside loopback. See [Configuration](../../README.md#configuration).
- Restart DBVision after setting the variable. Without it, DBVision does not serve the MCP endpoint or its OAuth discovery routes.
- Create an account on the instance. Sign-up is open until the first account exists, then only when `DBVISION_ALLOW_SIGNUP=true`.

Use the instance origin followed by `/mcp` in the commands below. The endpoint accepts `POST` only and supports both current and older Streamable HTTP clients without an MCP session.

## Add the server to Claude Code

```sh
claude mcp add --transport http dbvision https://dbvision.example.com/mcp
```

By default, Claude Code stores the server for you in the current project. Add `--scope user` to use it in every project, or `--scope project` to share it through the project's `.mcp.json`.

Run `claude mcp login dbvision`, or open `/mcp` inside Claude Code and choose the server to sign in. [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)

## Add the server to Codex

```sh
codex mcp add dbvision --url https://dbvision.example.com/mcp
codex mcp login dbvision
```

`codex mcp add` writes this entry to your Codex config, normally `~/.codex/config.toml`. You can also add it directly.

```toml
[mcp_servers.dbvision]
url = "https://dbvision.example.com/mcp"
```

For headless sign-in, add `--no-browser` to the login command. Open the printed URL in a browser and paste the full callback URL into the terminal.

Current Codex defaults to a Client ID Metadata Document (CIMD) when DBVision advertises it with public-client token authentication and Codex uses its default loopback callback. Codex uses dynamic client registration (DCR) when CIMD is unavailable for that configuration. You can select DCR explicitly with `codex mcp login dbvision --oauth-client-registration dcr`. [Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli#oauth-client-registration)

## First connection

1. A `POST /mcp` without a token returns `401`. Its `WWW-Authenticate` header points to `/.well-known/oauth-protected-resource/mcp`, which identifies the authorization server. The server publishes OAuth metadata at `/.well-known/oauth-authorization-server`.
2. The client identifies itself through CIMD or DCR. DBVision's [DCR policy](../adr/0016-allow-public-dynamic-registration-for-mcp.md) accepts public clients without a client secret, with HTTPS or loopback HTTP callbacks and without back-channel logout.
3. Sign in to DBVision if prompted. On the consent page, check the client name, redirect host, requested permissions and saved connections before approving. The client gets a token for the instance's `/mcp` URL.
4. Ask the client to list your DBVision connections to verify the setup.

## What the tools return

The tools act on the saved connections of the account that approved the client.

| Tool | Purpose |
| --- | --- |
| `list_connections` | Lists the saved connections: id, name and engine. |
| `list_tables` | Lists tables and views of a connection, optionally for one schema. |
| `describe_table` | Returns the columns, primary key, indexes and foreign keys of a table or view. |
| `sample_rows` | Reads the first rows of a table or view. |
| `run_query` | Runs one read-only SQL statement and returns up to 100 rows. |

Set the **AI data mode** in the connection form. DBVision applies the mode to MCP row and query results as well as to the built-in AI tools.

| Mode | `sample_rows` | `run_query` |
| --- | --- | --- |
| Schema only (default) | Refused with `data-mode-forbids-rows`. | Column metadata, the count of rows retained after result limits and the truncated flag. No row values. |
| Sample rows | Up to 20 rows. | Up to 20 rows. The result is marked truncated when there are more. |
| Query results | Up to 20 rows. | All returned rows, up to 100. |

Schema tools (`list_connections`, `list_tables`, `describe_table`) work in every mode. The serialized rows array is capped at 64 KiB, with `truncated` set when rows are omitted. The HTTP request body is capped at 1 MiB. `run_query` requires nonblank SQL without NUL characters.

## Remove access

DBVision has no client management screen.

- Disconnect on this machine with `claude mcp logout dbvision` and `claude mcp remove dbvision`, or with `codex mcp logout dbvision` and `codex mcp remove dbvision`.
- Set a connection to **Schema only** to stop sharing row values with AI clients. Delete the saved connection to remove access to it entirely.
- To invalidate issued MCP access tokens across the instance, follow the auth secret and signing key rotation steps in [Configuration](../../README.md#configuration). This also signs out DBVision users.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `401` on `POST /mcp` | Expected before sign-in. If sign-in never completes, check that `BETTER_AUTH_URL` is exactly the address the client uses: tokens are bound to `<BETTER_AUTH_URL>/mcp`. |
| `405` on `GET /mcp` | Expected. Use Streamable HTTP. The server responds with `Allow: POST` and offers no GET session stream. |
| `403` with `Forbidden` | The request hostname or `Origin` header differs from the configured public URL. Pass the public host through the reverse proxy. |
| The client cannot find `/mcp` or the OAuth metadata | `BETTER_AUTH_URL` is unset, so DBVision serves neither. Set it and restart. |
| Startup fails with `BETTER_AUTH_URL must be an origin...` | The value has a path, query, fragment or credentials. Use scheme and host only. |
| Client registration fails with `429` | Dynamic registration allows five requests per minute for the whole instance. Wait for the `Retry-After` delay. |
| Token requests fail with a server error after you changed `BETTER_AUTH_SECRET` | The `jwks` table still holds a key encrypted with the old secret. Stop DBVision, delete the rows, start it again, then sign in again from the client. See [Configuration](../../README.md#configuration). |
| `data-mode-forbids-rows` | The connection is set to Schema only. Change its AI data mode if you accept sharing rows. |
| `connection-not-found` | Check the ID with `list_connections`. If it appears and `run_query` still fails, check the connection and query in DBVision. |
