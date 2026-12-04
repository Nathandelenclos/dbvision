import { describe, expect, it } from "vitest";
import { createPostgresDriver } from "./driver.ts";

// Nothing listens on port 1: the connection is refused at once, without a database.
const unreachable = {
	host: "127.0.0.1",
	port: 1,
	database: "shop",
	user: "dbvision",
	password: "unused",
};

describe("createPostgresDriver", () => {
	it("closes without having connected", async () => {
		const driver = createPostgresDriver(unreachable);

		await expect(driver.close()).resolves.toBeUndefined();
	});

	it("reports a refused connection with the connection code", async () => {
		const driver = createPostgresDriver(unreachable);

		await expect(driver.test()).rejects.toMatchObject({
			name: "DriverError",
			code: "connection",
		});
		await expect(driver.introspect()).rejects.toMatchObject({
			code: "connection",
		});
		await driver.close();
	});

	it("opens a new pool when used after close", async () => {
		const driver = createPostgresDriver(unreachable);
		await driver.close();

		await expect(driver.test()).rejects.toMatchObject({ code: "connection" });
		await driver.close();
	});
});
