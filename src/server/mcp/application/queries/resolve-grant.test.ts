import { expect, it, vi } from "vitest";
import { resolveGrant } from "./resolve-grant.ts";

const scope = { userId: "user", clientId: "client" };
const now = new Date();

it("records no use without a grant", () => {
	const grants = { resolveGrant: () => undefined, recordUse: vi.fn() };
	expect(resolveGrant(grants, scope, now)).toBeUndefined();
	expect(grants.recordUse).not.toHaveBeenCalled();
});

it("returns the granted connections even when last use fails", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const grants = {
		resolveGrant: () => ["a"],
		recordUse: vi.fn(() => {
			throw new Error("database is locked");
		}),
	};
	expect(resolveGrant(grants, scope, now)).toEqual(["a"]);
	expect(grants.recordUse).toHaveBeenCalledWith(scope, now);
	expect(error).toHaveBeenCalledWith("MCP last use not recorded", {
		errorClass: "Error",
	});
	error.mockRestore();
});
