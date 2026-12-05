import { expect, it } from "vitest";
import { toDriverError } from "./errors.ts";

it.each([
	[1045, "auth"],
	[1049, "connection"],
	[1064, "syntax"],
	[1146, "syntax"],
	[1142, "permission"],
	[1143, "permission"],
	[1227, "permission"],
	[1792, "read-only"],
	[3024, "timeout"],
	[0, "other"],
])("maps MySQL error %s to %s", (errno, code) => {
	expect(
		toDriverError(Object.assign(new Error("engine message"), { errno })),
	).toMatchObject({ code, message: "engine message" });
});

it.each(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "PROTOCOL_CONNECTION_LOST"])(
	"maps %s to a connection error",
	(code) => {
		expect(
			toDriverError(Object.assign(new Error("connection failed"), { code }))
				.code,
		).toBe("connection");
	},
);

it("uses the last server-reported line number for a syntax error", () => {
	const error = Object.assign(
		new Error("syntax error near 'at line 1' at line 7"),
		{ errno: 1064 },
	);
	expect(toDriverError(error).position).toEqual({ line: 7 });
});
