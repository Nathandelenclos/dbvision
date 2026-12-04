import { describe, expect, it } from "vitest";
import { RequestError } from "../../lib/request-error.ts";
import { retryTransient } from "./client.ts";

describe("when a request to the server fails", () => {
	it("tries again after a network failure", () => {
		expect(retryTransient(0, new TypeError("Failed to fetch"))).toBe(true);
	});

	it("tries again after a server error", () => {
		expect(retryTransient(1, new RequestError("Unavailable", 503))).toBe(true);
	});

	it("gives up after two retries", () => {
		expect(retryTransient(2, new RequestError("Unavailable", 503))).toBe(false);
	});

	it("does not insist when the server refused the request", () => {
		expect(retryTransient(0, new RequestError("Unauthorized", 401))).toBe(
			false,
		);
	});
});
