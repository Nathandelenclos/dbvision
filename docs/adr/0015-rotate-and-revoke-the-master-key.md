# ADR-0015: Rotate and revoke the master key

Date: 2026-12-05

## Status
Accepted (Nathan Delenclos, 2026-12-05)

Amends the key-generation decision of [ADR-0009](0009-encrypt-stored-secrets-with-aes-256-gcm.md); the rest of ADR-0009 stands. Settles the choice that [ADR-0014](0014-route-target-database-executions-through-an-audited-driver.md) left to DBV-40 for `execution.statement`.

## Context and problem

[ADR-0009](0009-encrypt-stored-secrets-with-aes-256-gcm.md) encrypts stored secrets under one master key. Changing that key makes existing secrets unreadable. Its format reserved the `v1` prefix for both the format and the key generation, but operators need to rotate a key or remove a compromised key without re-entering every secret.

DBVision runs as a single process with one SQLite metadata database in WAL mode ([ADR-0005](0005-store-application-metadata-in-sqlite-through-drizzle.md)). Rotation covers the master key used by the secret box. The authentication secret has its own lifecycle.

A key can be exposed in three ways, and the answer differs: a leak (someone else may hold the key, and any copy of the database), routine rotation (nothing leaked, the operator wants a fresh key) and loss (nobody holds the key). Rotation alone cannot undo a leak, because the leaked key still opens every copy of the database made before. Revocation therefore means rotating and also replacing the secrets the key protected.

## Decision criteria

1. Keep all stored secrets readable after the previous key is removed.
2. Roll back every re-encryption if a value cannot be opened.
3. Keep existing sealed values and support self-hosted rotation without a new dependency or schema change.
4. An operator can rotate, revoke after a leak and recover from a lost key by following the README, without reading the code.

## Considered options

### A. Keep a single key and replace the stored secrets manually

Fails criterion 1: operators must know and re-enter every secret after changing the key. Criterion 2 does not apply, since nothing is re-encrypted, and a partial manual recovery can leave connections unusable. Meets criterion 3 for the format and dependencies. Meets criterion 4 only as a procedure the operator invents.

### B. Select keys by generation in the stored value

Meets criteria 1 and 2 with a transaction that rewrites all old values. Does not meet criterion 3 as stated: the stored prefix must carry a key identifier, which changes the format, and the operator must configure a key per generation. Each rotation grows the set of keys to keep and protect. Its advantage over option C is that a value sealed under an unknown key is reported as such, whereas option C cannot tell a missing key from a modified value. Meets criterion 4 with a longer procedure.

### C. Try the current key, then one previous key, and re-encrypt at startup

Meets criteria 1 and 2 by authenticating and re-encrypting all stored secrets in one transaction. Meets criterion 3 by keeping the existing format and using the existing crypto and SQLite libraries. Meets criterion 4 with two settings and two restarts. Limits: only one previous key, and a failure to open does not say whether the key was wrong or the value was modified.

## Decision

Choose option C. This decision accepts the amendment to ADR-0009's key-generation decision; the rest of ADR-0009 stands. The `v1` prefix identifies only the format. The secret box always seals with the current key. For a known format, it tries the current key first and tries the previous key only if GCM authentication fails. The previous key is read-only: nothing is ever sealed with it.

The operator supplies the current and previous keys at runtime. A previous key that is empty, not canonical base64 of 32 bytes, or equal to the current key stops startup. When a previous key is configured, DBVision re-encrypts every non-null sealed column value in one SQLite write transaction after migrations and before it listens, so no request runs during the re-encryption. A successful startup reports only the count of re-encrypted values. The operator then removes the previous key and restarts. Without a previous key, behavior is unchanged.

The sealed-column list lives in `src/server/crypto/`. Changing that list is covered by the risk gate. A test fails when the database schema holds a sealed column the list does not name, so a new column cannot be forgotten and left under the old key.

### Unreadable values

A credential that neither key can open aborts startup and rolls the transaction back, so nothing changes. This is the case for `connection.password`. The abort also catches a wrong previous key, because every installation with a saved connection holds at least one value that only the right key opens.

A credential that neither key can open aborts startup. History columns such as `execution.statement` may be registered as skippable: unreadable values stay untouched and are counted in a separate log line, and startup continues. ADR-0014 requires this for `execution.statement`: after a lost key, old statements stay unreadable until retention deletes them, and aborting on them would block every later rotation. DBV-26 registers that column with this policy when it creates the table. DBV-40 ships only `connection.password`, which aborts.

## Consequences

### Positive

- Rotation leaves stored secrets readable with the current key alone.
- The stored format, database schema and encryption algorithm stay the same.
- A rotation that cannot finish changes nothing and says which table, column and row failed, never the value.

### Negative

- Rotation requires two restarts. The first restart holds a SQLite write transaction until every sealed value has been processed. Each restart while the previous key is set re-seals everything again.
- The previous key remains in the running process until it is removed from configuration and DBVision restarts.
- Only one previous key is accepted. A failure to open reports the row, not whether the key was wrong or the value was modified.
- Re-sealing loads all rows of a column into memory. This is fine for connection passwords. `execution.statement` can reach hundreds of thousands of rows of about 11 KiB (ADR-0014), so DBV-26 must read that column in keyset pages inside the same transaction.
- Two instances must never share the data volume during rotation. An instance still running on the old key stops opening values once the new one has re-sealed them, and a value it writes with the old key afterwards cannot be opened once the previous key is removed. The runbook says to stop the old instance before starting the new one, which excludes rolling or blue/green replacement for this step.
- A leaked key can still open pre-rotation copies of the database, and older ciphertext that SQLite keeps inside the live files: freed pages left by deleted rows (for example a deleted connection, or rows the ADR-0014 retention sweep removed), and write-ahead log frames not yet overwritten. A test with `better-sqlite3` on 2026-12-05 found sealed values still readable in the database file after a delete and a full checkpoint, and gone only after `VACUUM`. The re-seal rewrites live rows in place, so it leaves little behind, but deleted rows leave residue. The runbook gives the mitigation: stop DBVision, run `PRAGMA wal_checkpoint(TRUNCATE)` and `VACUUM`, and destroy or rotate every backup and snapshot taken before the rotation. Backups remain the main exposure, and no step in DBVision can reach them.
- Revoking a leaked key is therefore complete only when the operator also replaces the underlying credentials (target database passwords, and the LLM keys of DBV-20). The README says so.

### Follow-up

- Add each new sealed metadata column to the list in `src/server/crypto/reseal.ts` when it is introduced. The schema test fails otherwise.
- DBV-26 registers `execution.statement` as skippable and reads it in pages.
- Document rotation, revocation and key loss in the README, including the residue mitigation and the single-instance rule.

## Links

- [ADR-0005: Store application metadata in SQLite through Drizzle](0005-store-application-metadata-in-sqlite-through-drizzle.md)
- [ADR-0009: Encrypt stored secrets with AES-256-GCM](0009-encrypt-stored-secrets-with-aes-256-gcm.md)
- [ADR-0014: Route target database executions through an audited driver](0014-route-target-database-executions-through-an-audited-driver.md)
- [DBV-40 and approved plan](https://kaneo.delenclosnathan.fr/dashboard/workspace/dgyOhKuSop5onz6mwRUqiGI7ZnslgZra/project/lc03v4rmb4xpwvy6fqwn2dxn/task/kyco4nop7etucneldpqqy9bb)
