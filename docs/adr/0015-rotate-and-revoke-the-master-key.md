# ADR-0015: Rotate and revoke the master key

Date: 2026-12-05

## Status
Proposed

## Context and problem

[ADR-0009](0009-encrypt-stored-secrets-with-aes-256-gcm.md) encrypts stored secrets under one master key. Changing that key makes existing secrets unreadable. Its format reserved the `v1` prefix for both the format and the key generation, but operators need to rotate a key or remove a compromised key without re-entering every secret.

DBVision runs as a single process with one SQLite metadata database. Rotation covers the master key used by the secret box. The authentication secret has its own lifecycle.

## Decision criteria

1. Keep all stored secrets readable after the previous key is removed.
2. Roll back every re-encryption if a value cannot be opened.
3. Keep existing sealed values and support self-hosted rotation without a new dependency or schema change.

## Considered options

### A. Keep a single key and replace the stored secrets manually

Fails criteria 1 and 2. Operators must know and re-enter every secret after changing the key, and a partial recovery can leave connections unusable. Meets criterion 3 for the format and dependencies.

### B. Select keys by generation in the stored value

Meets criteria 1 and 2 with a transaction that rewrites all old values. Could meet criterion 3 without a schema change, but each rotation would need a new generation and a mapping from generation to key.

### C. Try the current key, then one previous key, and re-encrypt at startup

Meets criteria 1 and 2 by authenticating and re-encrypting all stored secrets in one transaction. Meets criterion 3 by keeping the existing format and using the existing crypto and SQLite libraries.

## Decision

Choose option C. This amends the key-generation decision in ADR-0009. The `v1` prefix identifies only the format. The secret box always seals with the current key. For a known format, it tries the current key first and tries the previous key only if GCM authentication fails.

The operator supplies the current and previous keys at runtime. When a previous key is configured, DBVision re-encrypts every non-null sealed column value in one SQLite transaction after migrations and before accepting traffic. A value that neither key can open aborts startup and rolls back the transaction. A successful startup reports only the count of re-encrypted values. The operator then removes the previous key and restarts.

## Consequences

### Positive

- Rotation leaves stored secrets readable with the current key alone.
- The stored format, database schema and encryption algorithm stay the same.

### Negative

- Rotation requires two restarts. The first restart holds a SQLite write transaction until every sealed value has been processed.
- The previous key remains in the running process until it is removed from configuration and DBVision restarts.
- A leaked key can still open pre-rotation copies of the database. The operator must replace the underlying credentials too.

### Follow-up

Add each new sealed metadata column to the startup rotation list when it is introduced. Document rotation, revocation and key loss in the README.

## Links

- [ADR-0005: Store application metadata in SQLite through Drizzle](0005-store-application-metadata-in-sqlite-through-drizzle.md)
- [DBV-40 and approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/kyco4nop7etucneldpqqy9bb)
