# ADR-0017: Enforce MCP client access with a per-request grant

Date: 2026-12-05

## Status
Accepted (Nathan Delenclos, 2026-12-06)

## Context and problem

Better Auth verifies MCP access JWTs locally. Removing a stored token or consent leaves already-issued JWTs usable until expiry. [ADR-0006](0006-serve-mcp-with-the-official-sdk-behind-better-auth.md) deferred database-level permissions. [ADR-0016](0016-allow-public-dynamic-registration-for-mcp.md) identifies client management and revocation as a follow-up.

## Decision criteria

1. A client reaches only the connections the user selected.
2. The next MCP request and refresh attempt fail after revocation.
3. Users can inspect the granted connections and the client's last use.

## Considered options

### A. Keep authorization in OAuth scopes and access tokens

Connection claims can carry the selection. Local JWT validation keeps requests independent of metadata storage, but a revoked token retains its claims until expiry. Client activity still needs a separate record.

### B. Store a grant for each user and client

A grant stores the selected connection IDs and last use. Each MCP request reads the current grant and limits tools to that connection set. Revocation removes the grant, consent and stored tokens in one transaction. Each MCP request depends on a metadata read.

## Decision

Choose option B. The OAuth token identifies the user and client. The grant supplies the current connection permissions. The composite user/client key isolates users who authorize the same client. Foreign keys remove references to deleted connections and keep empty grants revocable.

## Consequences

### Positive

Users can revoke existing access before JWT expiry and keep other users' grants for the same client.

### Negative

Enforcement adds one indexed read per MCP request. Last-use recording adds at most one write per minute per grant.

### Follow-up

Ship grant storage first, then collect connection selections on the consent page before enforcing the grant on `/mcp`.

## Links

- [DBV-18 and approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/vdggjber2tan7gm6vo53s8tu)
