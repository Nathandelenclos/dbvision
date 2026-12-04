import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { DriverError } from "../target-databases/domain/port.ts";
import { driverErrorResponse } from "./driver-errors.ts";

function respond(error: DriverError) {
	return new Hono().get("/", (c) => driverErrorResponse(c, error)).request("/");
}

describe("the response to a failure in a target database", () => {
	it.each([
		["syntax", 400],
		["permission", 403],
		["read-only", 403],
		["timeout", 504],
		["connection", 502],
		["auth", 502],
		["other", 502],
	] as const)(
		"answers a %s failure with status %i and the engine's message",
		async (code, status) => {
			const response = await respond(
				new DriverError(code, "the engine said no"),
			);

			expect(response.status).toBe(status);
			expect(await response.json()).toEqual({
				error: { code, message: "the engine said no" },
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
				message: 'syntax error at or near "FORM"',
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
