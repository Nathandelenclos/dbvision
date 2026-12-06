# ADR-0016: Allow public dynamic registration for MCP

Date: 2026-12-05

## Status
Accepted (Nathan Delenclos, 2026-12-06)

## Context and problem

[ADR-0006](0006-serve-mcp-with-the-official-sdk-behind-better-auth.md) chose Client ID Metadata Documents (CIMD) and kept Dynamic Client Registration (DCR) disabled. Codex support for CIMD is undocumented. A client that relies on DCR must be able to register and request a user's consent on a self-hosted instance.

## Decision criteria

1. Keep CIMD as the preferred registration mechanism.
2. Allow clients that rely on DCR to connect.
3. Bound unauthenticated registration and enforce secure callbacks and authorization codes.

## Considered options

### A. Keep CIMD only

Existing clients can register through a metadata document served by the client operator. The instance exposes no anonymous registration endpoint and creates no DCR records. Clients that only implement DCR cannot connect.

### B. Keep CIMD and enable public DCR

CIMD remains available. Clients that implement DCR can register without an account. The instance may receive abusive registrations and must rate-limit the endpoint and validate client metadata.

## Decision

Choose option B. This amends criterion 3 and the DCR decision of ADR-0006. CIMD remains preferred, with DCR available for compatibility.

- DCR accepts public clients using `token_endpoint_auth_method: none`. Authorization code requests require PKCE with S256.
- DCR accepts HTTPS redirect URIs and HTTP callbacks on the loopback hosts `localhost`, `127.0.0.1`, and `[::1]`, subject to Better Auth's client-type and URI validation.
- The single DBVision instance accepts at most five registration requests per 60-second window. Every request counts, valid or not, because Better Auth runs this check before it validates the body. The limit is shared across callers.
- Dynamic clients cannot configure OIDC back-channel logout callbacks.
- Registration gives no access to the user's data. The user must sign in and consent before the client can exchange an authorization code.

## Consequences

### Positive

- DCR clients can register without operator setup. Clients supporting CIMD can present metadata tied to their domain.
- The public-client restriction avoids issuing client secrets through open registration.

### Negative

- DCR client names are self-asserted. A registration can impersonate a legitimate integration by name.
- Anonymous callers can consume the shared registration budget or grow the registry over time. The budget limits the rate of writes and deliberately trades per-client fairness for a limit independent of proxy headers.

### Follow-up

- DBV-18 adds client management and revocation.

## Links

- [ADR-0006](0006-serve-mcp-with-the-official-sdk-behind-better-auth.md)
- [DBV-16 and approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/dogihal8yjjdovz5o687koyh)
