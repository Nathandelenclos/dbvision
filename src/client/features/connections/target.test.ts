import { expect, it } from "vitest";
import { describeConnection, describeTarget } from "./target.ts";

const server = {
	engine: "postgres",
	host: "db.example",
	port: 5432,
	database: "shop",
	file: null,
} as const;

it("writes host, port and database for a server", () => {
	expect(describeTarget(server)).toBe("db.example:5432/shop");
	expect(describeConnection(server)).toBe("PostgreSQL at db.example:5432/shop");
});

it("leaves out what the connection does not have", () => {
	expect(describeTarget({ ...server, port: null, database: null })).toBe(
		"db.example",
	);
	expect(describeTarget({ ...server, database: null })).toBe("db.example:5432");
});

it("shows the file of a SQLite connection", () => {
	const sqlite = {
		engine: "sqlite",
		host: null,
		port: null,
		database: null,
		file: "archive.db",
	} as const;
	expect(describeTarget(sqlite)).toBe("archive.db");
	expect(describeConnection(sqlite)).toBe("SQLite file archive.db");
});
