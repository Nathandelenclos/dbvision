import { vi } from "vitest";
import type {
	ConnectionSettings,
	DatabaseDriver,
} from "../target-databases/domain/port.ts";

/** A driver that reaches no database. `test` behaves as given and succeeds by default. */
export function stubDriver(test: DatabaseDriver["test"] = async () => {}) {
	const unused = () => Promise.reject(new Error("Not stubbed"));
	return {
		introspect: unused,
		readPage: unused,
		execute: unused,
		test: vi.fn(test),
		close: vi.fn(async () => {}),
	} satisfies DatabaseDriver;
}

/** A driver factory that records the settings it receives and the drivers it hands out. */
export function stubDriverFactory(test?: DatabaseDriver["test"]) {
	const drivers: ReturnType<typeof stubDriver>[] = [];
	const createDriver = vi.fn((_settings: ConnectionSettings) => {
		const driver = stubDriver(test);
		drivers.push(driver);
		return driver;
	});
	return { createDriver, drivers };
}
