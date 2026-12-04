import { describe, expect, it, vi } from "vitest";
import type { ConnectionSettings } from "../domain/port.ts";
import { createPostgresDriver } from "./postgres/driver.ts";
import { availableEngines, createDriver } from "./registry.ts";

vi.mock("./postgres/driver.ts", { spy: true });

describe("driver registry", () => {
	it("lists only engines with an adapter", () => {
		expect(availableEngines()).toEqual(["postgres"]);
	});

	it("builds the PostgreSQL driver from the supplied settings", async () => {
		const settings = {
			engine: "postgres",
			host: "127.0.0.1",
			port: 5432,
			database: "shop",
			user: "dbvision",
			password: null,
			ssl: "disable",
		} satisfies ConnectionSettings;

		const driver = createDriver(settings);

		expect(createPostgresDriver).toHaveBeenCalledWith(settings);
		expect(driver).toBe(vi.mocked(createPostgresDriver).mock.results[0]?.value);
		await driver.close();
	});

	it.each(["mysql", "mssql", "sqlite"] as const)(
		"rejects %s because it has no adapter",
		(engine) => {
			const settings: ConnectionSettings =
				engine === "sqlite"
					? { engine, file: "shop.sqlite" }
					: {
							engine,
							host: "127.0.0.1",
							port: 1,
							database: "shop",
							user: "dbvision",
							password: null,
							ssl: "disable",
						};

			expect(() => createDriver(settings)).toThrow(
				`No database driver is available for ${engine}`,
			);
		},
	);

	it("does not treat inherited properties as factories", () => {
		const settings = { engine: "constructor" } as unknown as ConnectionSettings;

		expect(() => createDriver(settings)).toThrow(
			"No database driver is available for constructor",
		);
	});
});
