import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSecretBox, type SealedSecret } from "./secret-box.ts";

const box = createSecretBox(randomBytes(32));

/** Flips one bit in one dot-separated part of a sealed value. */
function tamper(sealed: SealedSecret, part: number) {
	const parts = sealed.split(".");
	const bytes = Buffer.from(parts[part] ?? "", "base64url");
	bytes[0] = (bytes[0] ?? 0) ^ 1;
	parts[part] = bytes.toString("base64url");
	return parts.join(".") as SealedSecret;
}

describe("secret box", () => {
	it("opens what it sealed", () => {
		for (const plaintext of ["s3cret pässword", ""]) {
			expect(box.open(box.seal(plaintext))).toBe(plaintext);
		}
	});

	it("seals the same plaintext differently each time", () => {
		expect(box.seal("same")).not.toBe(box.seal("same"));
	});

	it("does not leave the plaintext readable in the sealed value", () => {
		const sealed = box.seal("hunter2");

		expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
		expect(sealed).not.toContain("hunter2");
		expect(sealed).not.toContain(Buffer.from("hunter2").toString("base64url"));
	});

	it.each([
		["IV", 1],
		["tag", 2],
		["ciphertext", 3],
	])("refuses a value whose %s was modified", (_, part) => {
		expect(() => box.open(tamper(box.seal("secret"), part))).toThrow();
	});

	it("refuses a value sealed under another key", () => {
		const other = createSecretBox(randomBytes(32));

		expect(() => box.open(other.seal("secret"))).toThrow();
	});

	it("refuses an unknown format version", () => {
		const sealed = box.seal("secret").replace(/^v1\./, "v2.") as SealedSecret;

		expect(() => box.open(sealed)).toThrow(/Unknown sealed secret format/);
	});

	it("refuses a master key that is not 32 bytes", () => {
		expect(() => createSecretBox(randomBytes(16))).toThrow(/32 bytes/);
	});
});
