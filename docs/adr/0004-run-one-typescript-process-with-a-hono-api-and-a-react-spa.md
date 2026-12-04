# ADR-0004: Run one TypeScript process with a Hono API and a React SPA

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-04)

## Context and problem

DBVision has no code yet. The first scaffold needs a runtime, a server framework and a front-end model. The choice is costly to undo because every later feature builds on it.

What the product does at runtime:

- It keeps connection pools open to the target databases of each user.
- It streams long responses: MCP responses to external AI clients, and LLM responses for the built-in chat.
- It serves a UI that is only useful after login. No page needs search engine indexing.
- Self-hosters install it from one container image (see the [README](../../README.md)).

Three libraries are central to the product: the official MCP TypeScript SDK, Better Auth (user auth and the OAuth 2.1 server for MCP clients, ADR-0006) and the AI SDK (LLM calls with the user's own key). All three are TypeScript libraries.

A check of the current docs on 2026-12-04 (see Links) found that all three expose web-standard handlers: Better Auth takes a `Request` in `auth.handler()`, the MCP SDK v2 `createMcpHandler()` returns an object with a `fetch(Request)` method, and the AI SDK returns a streaming `Response`. Hono passes the raw `Request` through `c.req.raw` and sends a returned `Response` as is. The MCP SDK also ships a Hono adapter, `@modelcontextprotocol/hono`.

Out of scope: the database driver layer, the metadata store (ADR-0005), and the auth and MCP design (ADR-0006).

## Decision criteria

1. A self-hoster installs and runs one container.
2. The server holds long-lived state in process: database connection pools and open streaming responses.
3. The MCP SDK, Better Auth and the AI SDK work without an adapter layer written by the project.
4. One language for server and client, so types are shared and contributors learn one toolchain.
5. No server-side rendering work that brings nothing behind a login.

## Considered options

### A. One Node.js process: a Hono API that also serves a React SPA built with Vite
- One process, one image (criterion 1).
- A plain long-running Node.js server. Pools and streams live as long as the process (criterion 2).
- Better Auth, the MCP SDK and the AI SDK each document a Hono integration on Node.js (criterion 3, see Links).
- TypeScript end to end (criterion 4).
- The SPA is static files served by Hono. No SSR (criterion 5).
- Cons: the project wires routing, static file serving and the SPA fallback itself. Hono is a smaller ecosystem than Express.

### B. Next.js
- One process and one image are possible with standalone output (criterion 1).
- Its request model targets serverless functions. Keeping connection pools and long MCP streams in route handlers works on a self-hosted Node server but goes against the framework's defaults (criterion 2 weak).
- Better Auth and the AI SDK document Next.js route handlers, and the MCP SDK handler is fetch-based, so it fits one (criterion 3).
- TypeScript end to end (criterion 4).
- SSR and React Server Components bring nothing behind a login, and the framework is a larger runtime to ship (criterion 5). Image size was not measured.

### C. Separate API and front-end containers
- Fails criterion 1: self-hosters run and wire two containers, plus a reverse proxy or CORS setup.
- Meets criteria 2 to 5 with the same libraries as option A.

### D. Python or Go backend with a React SPA
- One container is possible (criterion 1). Long-lived pools are easy in both (criterion 2).
- Fails criterion 4: two languages, and API types are duplicated or generated.
- Weak on criterion 3: Better Auth and the AI SDK are TypeScript-only. The backend would need other libraries for user auth, the OAuth 2.1 server and multi-provider LLM calls.

## Decision

Option A. It is the only option that meets all five criteria. The deciding points are criterion 3, because the three central libraries plug into Hono through web-standard `Request` and `Response` objects, and criterion 1, because the API and the SPA ship as one process.

The process runs on the active Node.js LTS line. The exact version is pinned in the scaffold.

## Consequences

### Positive
- One image and one process to run. Self-hosters configure one port.
- Auth, MCP and AI handlers mount as plain routes. No glue code between frameworks.
- Shared TypeScript types between the API and the SPA.

### Negative
- The project owns the SPA plumbing: static file serving, the `index.html` fallback, cache headers and the order of routes. Better Auth's Hono guide requires its route to be registered before any catch-all route, so the SPA fallback must come last.
- No SSR. The first load downloads the whole SPA bundle before showing anything. Route-level code splitting is needed to keep it small.
- One process runs the UI, the API, MCP and the database pools. A crash or a blocked event loop takes everything down. CPU-heavy work (large result exports, for example) must stay off the main thread.
- Hono's Node.js support goes through the `@hono/node-server` adapter, one more dependency to keep up to date.

### Follow-up
- Scaffold ticket: pin the Node.js LTS version and the Hono, `@hono/node-server` and Vite versions. Write a test that the SPA fallback does not shadow `/api/auth/*` and `/mcp`.

## Links
- Docs checked with Context7 on 2026-12-04, with the latest npm versions on that date:
  - Hono (`/websites/hono_dev`, `hono` 4.13.23, `@hono/node-server` 2.1.11): "Node.js" getting started page, `serveStatic` from `@hono/node-server/serve-static`.
  - Better Auth (`/better-auth/better-auth`, `better-auth` 1.7.29): `docs/integrations/hono.mdx` and `docs/installation.mdx`, handler mounted with `app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))`.
  - MCP TypeScript SDK (`/modelcontextprotocol/typescript-sdk`, `@modelcontextprotocol/server` 2.4.0, `@modelcontextprotocol/hono` 2.0.2): `packages/middleware/hono/README.md`, `docs/migration/support-2026-07-28.md`.
  - AI SDK (`/websites/ai-sdk_dev`, `ai` 7.1.0): cookbook page "API servers: Hono", `streamText` returned through `createUIMessageStreamResponse` on `@hono/node-server`.
- ADR-0005, ADR-0006
- [Stack](../architecture/stack.md)
