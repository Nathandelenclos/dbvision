import sql from "mssql";
import { describe, expect, it } from "vitest";
import { toDriverError } from "./errors.ts";

describe("SQL Server driver errors", () => {
	it.each([
		[18456, "", "auth"],
		[4060, "", "connection"],
		[102, "", "syntax"],
		[156, "", "syntax"],
		[208, "", "syntax"],
		[2812, "", "syntax"],
		[16937, "", "read-only"],
		[16938, "", "read-only"],
		[229, "The SELECT permission was denied on an object.", "permission"],
		[230, "The UPDATE permission was denied on a column.", "read-only"],
		[
			229,
			"The VIEW DEFINITION permission was denied on an object.",
			"permission",
		],
		[229, "Permission denied.", "permission"],
		[262, "", "permission"],
		[297, "", "permission"],
		[300, "", "permission"],
		[916, "", "permission"],
		[6819, "", "other"],
	])("maps error %i (%s) to %s", (number, message, code) => {
		const error = Object.assign(new sql.RequestError(message), {
			number,
			lineNumber: 3,
		});
		expect(toDriverError(error)).toMatchObject({
			code,
			message,
			position: { line: 3 },
		});
	});

	it("uses the first server error and looks inside driver wrappers", () => {
		const first = Object.assign(new Error("Cannot view server state"), {
			number: 300,
		});
		const later = Object.assign(new Error("Other error"), {
			number: 50000,
			precedingErrors: [first],
		});
		expect(toDriverError(later)).toMatchObject({
			code: "permission",
			message: first.message,
			cause: later,
		});
		const login = Object.assign(new Error("Login failed"), {
			number: 18456,
			code: "ELOGIN",
		});
		expect(toDriverError(new sql.ConnectionError(login))).toMatchObject({
			code: "auth",
		});
	});

	it("distinguishes connection and request timeouts", () => {
		expect(
			toDriverError(
				new sql.ConnectionError("Connection timed out", "ETIMEOUT"),
			),
		).toMatchObject({ code: "connection" });
		expect(
			toDriverError(new sql.RequestError("Request timed out", "ETIMEOUT")),
		).toMatchObject({ code: "timeout" });
		expect(
			toDriverError(new sql.RequestError("Canceled", "ECANCEL")),
		).toMatchObject({ code: "other" });
	});
});
