import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { llmKeyAssociatedData } from "./llm-key-context.ts";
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

	it("opens values from either key and seals with the current key only", () => {
		const current = randomBytes(32);
		const previous = randomBytes(32);
		const rotating = createSecretBox(current, previous);
		const currentBox = createSecretBox(current);
		const previousBox = createSecretBox(previous);
		const value = randomBytes(12).toString("base64url");
		const sealed = rotating.seal(value);

		expect(rotating.open(previousBox.seal(value)) === value).toBe(true);
		expect(rotating.open(currentBox.seal(value)) === value).toBe(true);
		expect(currentBox.open(sealed) === value).toBe(true);
		expect(() => previousBox.open(sealed)).toThrow();
	});

	it("authenticates the associated data with either key", () => {
		const previous = randomBytes(32);
		const rotating = createSecretBox(randomBytes(32), previous);
		const aad = Buffer.from("owner:provider");
		for (const source of [rotating, createSecretBox(previous)]) {
			const sealed = source.seal("test-key-not-real", aad);

			expect(rotating.open(sealed, aad)).toBe("test-key-not-real");
			expect(() => rotating.open(sealed)).toThrow();
			expect(() => rotating.open(sealed, Buffer.from("wrong"))).toThrow();
		}
		expect(() => rotating.open(rotating.seal("no AAD"), aad)).toThrow();
	});

	it("encodes the LLM key context without ambiguity between its parts", () => {
		const contexts = [
			llmKeyAssociatedData("ab", "c"),
			llmKeyAssociatedData("a", "bc"),
			llmKeyAssociatedData("a", 'b","c'),
			llmKeyAssociatedData('a","b', "c"),
		];
		expect(new Set(contexts.map((context) => context.toString())).size).toBe(
			contexts.length,
		);
		const sealed = box.seal("test-key-not-real", contexts[0]);
		for (const context of contexts.slice(1)) {
			expect(() => box.open(sealed, context)).toThrow();
		}
	});

	it("rejects a value from a third key during rotation", () => {
		const rotating = createSecretBox(randomBytes(32), randomBytes(32));
		const sealed = box.seal(randomBytes(12).toString("base64url"));

		expect(() => rotating.open(sealed)).toThrow();
	});

	it("rejects an unknown format even with a matching previous key", () => {
		const previous = randomBytes(32);
		const rotating = createSecretBox(randomBytes(32), previous);
		const sealed = createSecretBox(previous)
			.seal(randomBytes(12).toString("base64url"))
			.replace(/^v1\./, "v2.") as SealedSecret;

		expect(() => rotating.open(sealed)).toThrow(/Unknown sealed secret format/);
	});

	it("refuses a previous key that is not 32 bytes", () => {
		expect(() => createSecretBox(randomBytes(32), randomBytes(16))).toThrow(
			/32 bytes/,
		);
	});
});
