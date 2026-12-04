import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** A secret encrypted by `seal`. Only this type may reach a column that stores secrets. */
export type SealedSecret = string & { readonly __brand: "SealedSecret" };

const algorithm = "aes-256-gcm";
const version = "v1";
const ivLength = 12;
const tagLength = 16;

/**
 * Encrypts secrets with AES-256-GCM under `masterKey` (32 bytes), see ADR-0009.
 * Stored format: `v1.<iv>.<tag>.<ciphertext>`, each part in base64url.
 */
export function createSecretBox(masterKey: Buffer) {
	if (masterKey.length !== 32) {
		throw new Error("The master key must be 32 bytes.");
	}
	return {
		seal(plaintext: string): SealedSecret {
			const iv = randomBytes(ivLength);
			const cipher = createCipheriv(algorithm, masterKey, iv, {
				authTagLength: tagLength,
			});
			const ciphertext = Buffer.concat([
				cipher.update(plaintext, "utf8"),
				cipher.final(),
			]);
			const encoded = [iv, cipher.getAuthTag(), ciphertext].map((part) =>
				part.toString("base64url"),
			);
			return [version, ...encoded].join(".") as SealedSecret;
		},

		/** Throws when the value was modified, sealed under another key, or has an unknown format. */
		open(sealed: SealedSecret): string {
			const [prefix, iv, tag, ciphertext, ...rest] = sealed.split(".");
			if (
				prefix !== version ||
				iv === undefined ||
				tag === undefined ||
				ciphertext === undefined ||
				rest.length > 0
			) {
				throw new Error("Unknown sealed secret format.");
			}
			const decipher = createDecipheriv(
				algorithm,
				masterKey,
				Buffer.from(iv, "base64url"),
				{ authTagLength: tagLength },
			);
			decipher.setAuthTag(Buffer.from(tag, "base64url"));
			return Buffer.concat([
				decipher.update(Buffer.from(ciphertext, "base64url")),
				decipher.final(),
			]).toString("utf8");
		},
	};
}
