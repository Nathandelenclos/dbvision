import pg from "pg";
import { describe, expect, it } from "vitest";
import { DriverError } from "../../domain/errors.ts";
import { isDatabaseFailure, toDriverError } from "./errors.ts";

/** Shape of the errors `pg` rejects with: a message and the SQLSTATE in `code`. */
function postgresError(code: string | undefined, message = "engine message") {
	return Object.assign(new Error(message), { code });
}

describe("toDriverError", () => {
	it.each([
		["28P01", "auth"],
		["28000", "auth"],
		["08006", "connection"],
		["3D000", "connection"],
		["57014", "timeout"],
		["42601", "syntax"],
		["42P01", "syntax"],
		["42501", "permission"],
		["25006", "read-only"],
		["23505", "other"],
	])("maps SQLSTATE %s to %s", (sqlState, code) => {
		expect(toDriverError(postgresError(sqlState)).code).toBe(code);
	});

	it.each([
		"ECONNREFUSED",
		"ECONNRESET",
		"ENOTFOUND",
		"EAI_AGAIN",
		"ETIMEDOUT",
		"EHOSTUNREACH",
	])("maps the network error %s to connection", (code) => {
		expect(toDriverError(postgresError(code)).code).toBe("connection");
	});

	it("keeps the engine message and the original error as cause", () => {
		const original = postgresError("42601", 'syntax error at or near "SELEC"');

		const error = toDriverError(original);

		expect(error).toBeInstanceOf(DriverError);
		expect(error.message).toBe('syntax error at or near "SELEC"');
		expect(error.cause).toBe(original);
	});

	it("returns a DriverError unchanged", () => {
		const error = new DriverError("timeout", "too slow");

		expect(toDriverError(error)).toBe(error);
	});

	it("maps a value that is not an Error to other and keeps it as cause", () => {
		const error = toDriverError("boom");

		expect(error.code).toBe("other");
		expect(error.message).toBe("boom");
		expect(error.cause).toBe("boom");
	});

	it("gives an error without code the code chosen by the caller", () => {
		const timeout = new Error("timeout exceeded when trying to connect");

		expect(toDriverError(timeout).code).toBe("other");
		expect(toDriverError(timeout, "connection").code).toBe("connection");
		expect(toDriverError(postgresError(undefined), "connection").code).toBe(
			"connection",
		);
		expect(toDriverError(postgresError("28P01"), "connection").code).toBe(
			"auth",
		);
	});
});

describe("isDatabaseFailure", () => {
	it("accepts server errors and plain errors from the connection", () => {
		expect(isDatabaseFailure(new pg.DatabaseError("boom", 0, "error"))).toBe(
			true,
		);
		expect(isDatabaseFailure(postgresError("ECONNRESET"))).toBe(true);
		expect(
			isDatabaseFailure(new Error("Connection terminated unexpectedly")),
		).toBe(true);
		expect(
			isDatabaseFailure(
				Object.assign(new AggregateError([]), { code: "ECONNREFUSED" }),
			),
		).toBe(true);
	});

	it("rejects programming errors and non-errors", () => {
		expect(isDatabaseFailure(new TypeError("x is undefined"))).toBe(false);
		expect(isDatabaseFailure(new RangeError("bad limit"))).toBe(false);
		expect(isDatabaseFailure("boom")).toBe(false);
	});
});
