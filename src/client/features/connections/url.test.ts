import { describe, expect, it } from "vitest";
import { parseConnectionUrl } from "./url.ts";

describe("parseConnectionUrl", () => {
	it.each([
		["postgres", "postgres", "5432"],
		["postgresql", "postgres", "5432"],
		["mysql", "mysql", "3306"],
		["mariadb", "mysql", "3306"],
		["mssql", "mssql", "1433"],
		["sqlserver", "mssql", "1433"],
	])("reads %s with its default port", (scheme, engine, port) => {
		expect(parseConnectionUrl(`${scheme}://reader@DB.example/db`)).toEqual({
			engine,
			host: "db.example",
			port,
			database: "db",
			user: "reader",
			password: "",
			ssl: "disable",
		});
	});

	it("decodes the user, password and database and preserves IPv6 and the explicit port", () => {
		const password = `${crypto.randomUUID()}@:%/`;
		expect(
			parseConnectionUrl(
				`postgres://a%2Bb:${encodeURIComponent(password)}@[::1]:5433/Quarter%20one`,
			),
		).toEqual({
			engine: "postgres",
			host: "::1",
			port: "5433",
			user: "a+b",
			password,
			database: "Quarter one",
			ssl: "disable",
		});
	});

	it.each([
		["postgres://reader@db/app?sslmode=verify-full", "verify-full"],
		["mysql://reader@db/app?ssl-mode=REQUIRED", "require"],
		["mssql://reader@db/app?encrypt=true", "verify-full"],
		["mssql://reader@db/app?encrypt=false", "disable"],
	])("reads TLS settings from %s", (url, ssl) => {
		expect(parseConnectionUrl(url)).toMatchObject({ ssl });
	});

	it.each([
		"sqlite:archive%20one.db",
		"sqlite:///archive%20one.db",
		"file:///archive%20one.db",
	])("imports a SQLite file name from %s", (url) => {
		expect(parseConnectionUrl(url)).toEqual({
			engine: "sqlite",
			file: "archive one.db",
		});
	});

	it.each([
		"not a URL",
		"https://db/app",
		"postgres://reader@db:0/app",
		"postgres://reader@db:65536/app",
		"postgres://reader@db/%FF",
		"postgres://reader@db/app?sslmode=unknown",
		"postgres://reader@db/app?sslmode=require&sslmode=disable",
		"file:///private/../app.db",
		"sqlite:../archive.db",
		"sqlite://remote/archive.db",
		"file://localhost/archive.db",
		"sqlite:app%2Farchive.db",
		"file:///C%3A%5Carchive.db",
	])("rejects invalid URLs or unsupported settings (%s)", (url) => {
		expect(parseConnectionUrl(url)).toBeUndefined();
	});
});
