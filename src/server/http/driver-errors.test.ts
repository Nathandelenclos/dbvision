import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { DriverError } from "../target-databases/domain/port.ts";
import { driverErrorResponse } from "./driver-errors.ts";

function respond(error: DriverError) {
	return new Hono().get("/", (c) => driverErrorResponse(c, error)).request("/");
}

describe("the response to a failure in a target database", () => {
	it.each([
		["syntax", 400, "The database rejected the statement."],
		["permission", 403, "The database denied permission."],
		["read-only", 403, "The database connection is read-only."],
		["timeout", 504, "The database request timed out."],
		["connection", 502, "Could not connect to the database."],
		["auth", 502, "Database authentication failed."],
		["other", 502, "The database operation failed."],
	] as const)(
		"answers a %s failure with status %i and a safe message",
		async (code, status, message) => {
			const response = await respond(
				new DriverError(code, "the engine said no"),
			);

			expect(response.status).toBe(status);
			expect(await response.json()).toEqual({
				error: { code, message },
			});
		},
	);

	it("says where the error is in the SQL when the engine gave a position", async () => {
		const response = await respond(
			new DriverError("syntax", 'syntax error at or near "FORM"', {
				position: { line: 2, column: 10 },
			}),
		);

		expect(await response.json()).toEqual({
			error: {
				code: "syntax",
				message: "The database rejected the statement.",
				position: { line: 2, column: 10 },
			},
		});
	});

	it("leaves out what caused the error", async () => {
		const response = await respond(
			new DriverError("connection", "connection refused", {
				cause: new Error("internal detail"),
			}),
		);

		expect(await response.text()).not.toContain("internal detail");
	});
});
