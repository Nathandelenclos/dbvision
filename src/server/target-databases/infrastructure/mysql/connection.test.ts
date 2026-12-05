import mysql from "mysql2";
import { describe, expect, it, vi } from "vitest";
import type { ServerConnectionSettings } from "../../domain/port.ts";
import { createMysqlConnections, poolOptions } from "./connection.ts";

vi.mock("mysql2", { spy: true });

const settings = {
	engine: "mysql",
	host: "mysql.example.test",
	port: 3306,
	database: "shop",
	user: "dbvision",
	password: null,
	ssl: "disable",
} satisfies ServerConnectionSettings<"mysql">;

describe("MySQL connections", () => {
	it("fails closed when verify-full cannot check an IP identity", () => {
		expect(() =>
			poolOptions({ ...settings, host: "127.0.0.1", ssl: "verify-full" }),
		).toThrow("requires a DNS hostname");
	});

	it.each([
		["disable", undefined],
		["require", { rejectUnauthorized: false }],
		["verify-full", { verifyIdentity: true }],
	] as const)("maps %s TLS options", (ssl, expected) => {
		expect(poolOptions({ ...settings, ssl })).toMatchObject({
			ssl: expected,
			multipleStatements: false,
		});
	});

	it("opens the pool on demand, sets read-only mode and recreates the pool after close", async () => {
		const client = {
			promise: () => ({ query }),
			release: vi.fn(),
			destroy: vi.fn(),
		};
		const query = vi.fn((sql: unknown) =>
			Promise.resolve(
				typeof sql === "object"
					? [[["GRANT USAGE ON *.* TO `dbvision`@`%`"]]]
					: [[{ Variable_name: "activate_all_roles_on_login", Value: "OFF" }]],
			),
		);
		const end = vi.fn().mockResolvedValue(undefined);
		vi.mocked(mysql.createPool).mockImplementation(
			() =>
				({
					getConnection: (
						callback: (error: null, value: typeof client) => void,
					) => callback(null, client),
					promise: () => ({ end }),
				}) as unknown as ReturnType<typeof mysql.createPool>,
		);
		try {
			const connections = createMysqlConnections(settings);
			expect(mysql.createPool).not.toHaveBeenCalled();
			await connections.withClient(async () => {});
			expect(query).toHaveBeenCalledWith("SET SESSION TRANSACTION READ ONLY");
			expect(client.release).toHaveBeenCalledOnce();
			await connections.close();
			expect(end).toHaveBeenCalledOnce();
			const failure = Object.assign(new Error("lost"), {
				code: "PROTOCOL_CONNECTION_LOST",
			});
			await expect(
				connections.withClient(async () => {
					throw failure;
				}),
			).rejects.toMatchObject({ code: "connection" });
			expect(mysql.createPool).toHaveBeenCalledTimes(2);
			expect(client.destroy).toHaveBeenCalledOnce();
		} finally {
			vi.restoreAllMocks();
		}
	});
});
