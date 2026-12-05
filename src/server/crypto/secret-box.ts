import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** A secret encrypted by `seal`. Only this type may reach a column that stores secrets. */
export type SealedSecret = string & { readonly __brand: "SealedSecret" };

const algorithm = "aes-256-gcm";
const version = "v1";
const ivLength = 12;
const tagLength = 16;

/**
 * Encrypts with the current AES-256-GCM key. The previous key can only open values.
 * The `v1` prefix identifies the format, regardless of which key sealed a value.
 */
export function createSecretBox(current: Buffer, previous?: Buffer) {
	if (current.length !== 32) {
		throw new Error("The master key must be 32 bytes.");
	}
	if (previous && previous.length !== 32) {
		throw new Error("The previous master key must be 32 bytes.");
	}
	return {
		seal(plaintext: string, associatedData?: Buffer): SealedSecret {
			const iv = randomBytes(ivLength);
			const cipher = createCipheriv(algorithm, current, iv, {
				authTagLength: tagLength,
			});
			if (associatedData) cipher.setAAD(associatedData);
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
		open(sealed: SealedSecret, associatedData?: Buffer): string {
			const [prefix, encodedIv, encodedTag, encodedCiphertext, ...rest] =
				sealed.split(".");
			if (
				prefix !== version ||
				encodedIv === undefined ||
				encodedTag === undefined ||
				encodedCiphertext === undefined ||
				rest.length > 0
			) {
				throw new Error("Unknown sealed secret format.");
			}
			const iv = Buffer.from(encodedIv, "base64url");
			const tag = Buffer.from(encodedTag, "base64url");
			const ciphertext = Buffer.from(encodedCiphertext, "base64url");

			function openWith(key: Buffer, retryKey?: Buffer): string {
				const decipher = createDecipheriv(algorithm, key, iv, {
					authTagLength: tagLength,
				});
				if (associatedData) decipher.setAAD(associatedData);
				decipher.setAuthTag(tag);
				const plaintext = decipher.update(ciphertext);
				let final: Buffer;
				try {
					// GCM authenticates at final(). A format or setup error must not trigger a retry.
					final = decipher.final();
				} catch (error) {
					if (retryKey) return openWith(retryKey);
					throw error;
				}
				return Buffer.concat([plaintext, final]).toString("utf8");
			}

			return openWith(current, previous);
		},
	};
}
