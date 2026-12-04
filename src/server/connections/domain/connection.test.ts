import { describe, expect, it } from "vitest";
import {
	InvalidConnectionError,
	supportedTarget,
	type TargetFields,
	toTarget,
} from "./connection.ts";

const server = {
	engine: "postgres",
	host: "db.internal",
	port: 5432,
	database: "shop",
	user: "reader",
	ssl: "verify-full",
} satisfies TargetFields;

describe("connection target", () => {
	it("keeps the server fields of a server engine and drops the file", () => {
		expect(toTarget({ ...server, file: "shop.db" })).toEqual(server);
	});

	it("connects without SSL when no mode is given", () => {
		expect(toTarget({ ...server, ssl: null })).toEqual({
			...server,
			ssl: "disable",
		});
	});

	it("keeps only the file of a SQLite connection", () => {
		expect(toTarget({ ...server, engine: "sqlite", file: "shop.db" })).toEqual({
			engine: "sqlite",
			file: "shop.db",
		});
	});

	it.each([
		{ host: null },
		{ host: "" },
		{ port: null },
		{ database: null },
		{ user: null },
	])("refuses a server connection with %o", (missing) => {
		expect(() => toTarget({ ...server, ...missing })).toThrow(
			new InvalidConnectionError(
				"A postgres connection requires host, port, database and user.",
			),
		);
	});

	it("refuses a SQLite connection without a file", () => {
		expect(() => toTarget({ engine: "sqlite", file: null })).toThrow(
			new InvalidConnectionError("A sqlite connection requires file."),
		);
	});

	it("refuses to save a connection for an engine that has no driver", () => {
		expect(() => supportedTarget(server, ["sqlite"])).toThrow(
			new InvalidConnectionError(
				"No database driver is available for postgres.",
			),
		);
	});

	it("accepts a connection for an engine that has a driver", () => {
		expect(supportedTarget(server, ["postgres"])).toEqual(server);
	});
});
