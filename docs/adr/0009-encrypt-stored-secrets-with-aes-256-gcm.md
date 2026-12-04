# ADR-0009: Encrypt stored secrets with AES-256-GCM

Date: 2026-12-04

## Status
Accepted (Nathan Delenclos, 2026-12-04)

## Context and problem

DBVision will store secrets in its SQLite metadata database (ADR-0005): passwords of saved connections to target databases (DBV-6) and users' LLM provider keys (DBV-20). ADR-0005 left their encryption at rest to a later decision.

The database file sits in the data volume with mode `0600`. Anyone who gets a copy of the file reads every secret in it: a leaked backup, a volume snapshot shared for support, a copy left on another disk. File permissions do not protect a copy.

Constraints:
- One container and one volume per installation (ADR-0004, ADR-0005). Self-hosters may have no key management service.
- The application needs the plaintext at runtime, to open a connection or call an LLM API. Hashing is not an option.
- No new dependency for something `node:crypto` covers.

Out of scope: rotating the key (this ADR prepares it), storing any secret (DBV-6, DBV-20), and protecting a running process whose memory an attacker can read.

## Decision criteria

1. A copy of the database file alone does not reveal any secret.
2. A modified stored value is detected, not decrypted into a wrong secret.
3. Works in a single container with no external service.
4. No new dependency.
5. The stored format leaves room for key rotation without a schema change.

## Considered options

### A. Keep secrets in plaintext, rely on file permissions
- Fails criterion 1: any copy of the file exposes every secret.
- Meets criteria 3 to 5 trivially.
- No code to write.

### B. AES-256-GCM in the application with `node:crypto`, under one master key
- Meets criterion 1 as long as the key is not in the same copy as the database (see Decision for where the key lives).
- Meets criterion 2: GCM authenticates each value with a 16-byte tag. A modified IV, tag or ciphertext fails to decrypt.
- Meets criteria 3 and 4: `createCipheriv("aes-256-gcm", …)` is part of Node.
- Meets criterion 5 with a version prefix on each stored value.
- Cons: the application holds the key in memory and in its configuration; key management is ours to document.

### C. Envelope encryption with an external KMS or Vault
- Meets criteria 1, 2 and 5, with rotation and audit handled by the KMS.
- Fails criterion 3: self-hosters must run or rent a KMS and give the container credentials for it.
- Fails criterion 4: each provider needs its SDK.

## Decision

Option B. It is the only option that meets all five criteria. Option C may come later as an optional key source for installations that have a KMS.

- Algorithm: AES-256-GCM, a random 12-byte IV per value, a 16-byte tag.
- Stored format: `v1.<iv>.<tag>.<ciphertext>`, each part in base64url. `v1` names the format and the key generation, so a later key can decrypt old values by version.
- Code: `createSecretBox(masterKey)` in `src/server/crypto/secret-box.ts` returns `seal` and `open`. `seal` returns a branded `SealedSecret` type, so a plaintext string cannot reach a secret column by mistake. `open` throws on a modified value, a wrong key or an unknown version.
- Master key: 32 bytes, from `DBVISION_MASTER_KEY` (base64) when set. A key of the wrong length stops startup. Without the variable, DBVision generates the key on first start into `<dataDir>/master-key` (mode `0600`, exclusive create), as it does for `auth-secret`, and logs a warning at each start.

The maintainer chose to generate the key rather than refuse to start without the variable. It keeps first start free of configuration. The cost is that, by default, the key sits in the data directory next to the database, so a backup of the whole directory holds both. The warning and the README tell self-hosters to set `DBVISION_MASTER_KEY` to keep the key elsewhere.

## Consequences

### Positive
- A copy of `dbvision.db` alone reveals no stored secret.
- Tampering with a stored value is detected when it is read.
- No new dependency and no extra service.

### Negative
- Losing the master key makes every stored secret unreadable. Users then re-enter connection passwords and LLM keys. Self-hosters must back up the key, apart from the data when they use `DBVISION_MASTER_KEY`.
- With the default generated key, a backup of the full data directory holds the key next to the data, so criterion 1 only holds for copies of the database file.
- One key encrypts both connection passwords and LLM keys. A key leak exposes both kinds of secret.
- A sealed value is not bound to the row that holds it: someone who can write to the database can swap two sealed values without detection. GCM associated data (for example the row id) would prevent it; DBV-6 and DBV-20 can add it.
- The key lives in process memory and in the environment or a file. This does not protect against an attacker who controls the running container.
- No rotation yet. Changing the key today means re-entering every secret.

### Follow-up
- DBV-6 and DBV-20 store secrets only as `SealedSecret` and never return a decrypted secret from the API.
- Key rotation: accept an old key to open `v1` values, seal new values under a new version, and re-encrypt stored values.
- Rotation and revocation of the master key are tracked in DBV-40, required before the first release.
- Document the master key in the backup and restore guide (ADR-0005 follow-up).

## Links
- Node.js `crypto` docs checked with Context7 on 2026-12-04 (`/websites/nodejs_api`): `createCipheriv`, `decipher.setAuthTag` with `authTagLength`, and DEP0182 (short GCM tags rejected without an explicit `authTagLength`).
- NIST SP 800-38D, recommendation for GCM.
- ADR-0004, ADR-0005
