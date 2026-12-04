# ADR-0006: Serve MCP with the official SDK behind Better Auth

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-04)

## Context and problem

DBVision has two kinds of callers:

- users of the web UI, who sign in to the instance;
- external AI clients (MCP clients) that act for a user and call DBVision's MCP server.

MCP clients authorize with OAuth 2.1. The client discovers the authorization server through protected resource metadata (RFC 9728), the user signs in and consents, and the client gets an access token bound to the MCP server as its resource. Clients that the instance has never seen need a way to register. The MCP specification offers Client ID Metadata Documents (CIMD) and dynamic client registration (DCR). Open DCR lets anyone register a client on an instance exposed to the internet.

Both kinds of callers map to the same users, stored in the metadata database (ADR-0005). The product runs as one process (ADR-0004).

A check of the current docs on 2026-12-04 (see Links) found:

- Better Auth ships the MCP authorization server as `mcp()` in `@better-auth/mcp`. It wraps `@better-auth/oauth-provider`, requires the `jwt()` plugin for signing keys and the JWKS endpoint, serves RFC 9728 metadata and binds tokens to the configured MCP `resource`. CIMD is a separate plugin, `cimd()` from `@better-auth/cimd`, with `metadataProfile: "mcp-2026-07-28"` (CIMD draft-00). DCR stays disabled unless explicitly enabled.
- `requireMcpAuth()` from `@better-auth/mcp` wraps a fetch-style handler and verifies the access token locally: signature against the JWKS, audience, issuer and optional scopes.
- The official MCP TypeScript SDK is now split into v2 packages. `createMcpHandler()` from `@modelcontextprotocol/server` serves MCP protocol version 2026-07-28 per request, through a `fetch(Request)` method. By default it also serves 2025-era clients, which use the streamable HTTP transport, in stateless mode (`legacy: "stateless"`). Better Auth's MCP guide recommends `legacy: "reject"` and exposing only `POST`.

The approved plan says "streamable HTTP". In SDK v2 terms, that is the 2025-era path of `createMcpHandler()`, and the 2026-07-28 protocol is the default. This ADR keeps `POST /mcp` behind the auth middleware and leaves the legacy mode open (see Follow-up).

Better Auth's guide shows `requireMcpAuth()` in a Next.js route. No Hono example was found. The composition with Hono below relies on the fetch-style signature of both functions and is not verified by a running example.

Out of scope: the MCP tools exposed, scopes and permissions per tool, and read-only enforcement on target databases.

## Decision criteria

1. No extra container (ADR-0004).
2. Implements what MCP clients expect: OAuth 2.1 with PKCE, RFC 9728 metadata, tokens bound to the MCP resource, and client registration without manual setup by the user.
3. Open client registration is off by default.
4. Web UI users and MCP clients share one user base, stored in the metadata database (ADR-0005).
5. The project writes no OAuth or token handling code.

## Considered options

The official MCP TypeScript SDK serves the MCP protocol in every option. No alternative to it was considered. The options differ on authentication.

### A. Better Auth for user auth and as the OAuth 2.1 server, with `@better-auth/mcp`
- A library inside the process (criterion 1).
- `mcp()` with `jwt()` covers OAuth 2.1, RFC 9728 metadata and resource binding. `cimd()` lets new clients register through a metadata document (criterion 2).
- DCR is disabled unless enabled (criterion 3).
- Same Better Auth instance for sessions and OAuth, on the Drizzle SQLite adapter (criterion 4).
- Token verification comes from `requireMcpAuth()` (criterion 5).
- Cons: the MCP plugin and CIMD support are recent and follow draft specifications. The project depends on Better Auth's pace for fixes.

### B. A separate identity provider container
- Fails criterion 1: one more container for self-hosters, with its own database and upgrades.
- Mature OAuth 2.1 support (criteria 2, 3, 5). CIMD support depends on the product chosen and was not checked.
- Users live in the identity provider and must be synced with DBVision's own data (criterion 4 weak).

### C. Hand-written OAuth 2.1 server
- Meets criteria 1 and 4.
- Fails criterion 5: the project writes and maintains authorization code, token, PKCE and metadata handling, a large security exposure for one maintainer.

## Decision

Option A. It meets all five criteria. Options B and C each fail one hard criterion: one more container, or security code written by the project.

Setup:

- Better Auth with `jwt()`, `mcp({ loginPage, consentPage, resource })` and `cimd()`. DCR stays disabled. Better Auth's route is mounted on Hono at `/api/auth/*`.
- The MCP server is built with `createMcpHandler()` from `@modelcontextprotocol/server` v2, wrapped in `requireMcpAuth()` with the same `resource`, and mounted on Hono at `POST /mcp`. Only `POST` is routed.

## Consequences

### Positive
- One auth library for the web UI and MCP clients, one user table, one session store.
- Standard OAuth discovery works for MCP clients without manual client setup by the user.
- Access tokens are verified locally from the JWKS. No call to an external server per MCP request.

### Negative
- CIMD makes the server fetch a URL supplied by the client. That is a server-side request forgery exposure on self-hosted networks. The protections in `@better-auth/cimd/node` have not been checked.
- The MCP plugin follows MCP 2026-07-28 and CIMD draft-00. A spec change can force an upgrade with breaking configuration.
- If the legacy mode is `reject`, 2025-era MCP clients cannot connect. If it is `stateless`, two protocol eras run on the same endpoint and both need tests.
- The project must build the login and consent pages in the SPA.
- The JWT plugin needs Better Auth's `/token` route disabled, as the MCP plugin docs show. That setting is easy to miss.
- All of this code is security-sensitive and falls under the risk gate (ADR-0001).

### Follow-up
- Maintainer: choose the legacy mode of `createMcpHandler()` (`reject` or `stateless`) before the MCP ticket.
- MCP ticket: check how `@better-auth/cimd/node` restricts metadata fetches (private addresses, redirects, size, timeouts) and add restrictions if needed. Write an end-to-end test of discovery, CIMD registration, consent and a tool call.
- Track Better Auth and MCP SDK releases for spec changes.

## Links
- Docs checked with Context7 on 2026-12-04, with the latest npm versions on that date:
  - Better Auth (`/better-auth/better-auth`, `better-auth`, `@better-auth/mcp`, `@better-auth/cimd` and `@better-auth/oauth-provider` all 1.7.29): `docs/plugins/mcp.mdx`, `packages/mcp/README.md`, `packages/mcp/src/plugin.ts`, `docs/integrations/hono.mdx`.
  - MCP TypeScript SDK (`/modelcontextprotocol/typescript-sdk`, `@modelcontextprotocol/server` 2.4.0, `@modelcontextprotocol/hono` 2.0.2, `@modelcontextprotocol/node` 2.1.2): `docs/migration/support-2026-07-28.md`, `docs/serving/legacy-clients.md`, `packages/middleware/hono/README.md`.
- ADR-0001, ADR-0004, ADR-0005
