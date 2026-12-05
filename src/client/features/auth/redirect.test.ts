import { describe, expect, it } from "vitest";
import { safeRedirect } from "./redirect.ts";

describe("after sign-in", () => {
	it("returns the user to the page they asked for", () => {
		expect(safeRedirect("/connections?tab=recent")).toBe(
			"/connections?tab=recent",
		);
	});

	it.each([
		["another site", "https://evil.example/"],
		["a protocol-relative address", "//evil.example/"],
		["a backslash address", "/\\evil.example/"],
		["a protocol-relative address with a tab", "/\t/evil.example/"],
		["a script address", "javascript:alert(1)"],
		["nothing", undefined],
	])("sends the user home when the target is %s", (_, target) => {
		expect(safeRedirect(target)).toBe("/");
	});
});
