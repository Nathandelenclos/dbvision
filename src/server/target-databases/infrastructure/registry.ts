import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { DriverError } from "../domain/errors.ts";
import type {
	ConnectionSettings,
	DriverFactory,
	Engine,
} from "../domain/port.ts";
import { createMssqlDriver } from "./mssql/driver.ts";
import { createMysqlDriver } from "./mysql/driver.ts";
import { createPostgresDriver } from "./postgres/driver.ts";
import { createSqliteDriver } from "./sqlite/driver.ts";

export function dataDirectory(): string {
	return process.env.DBVISION_DATA_DIR ?? "./data";
}

export function validateSqliteConfiguration(): void {
	const directory = process.env.DBVISION_SQLITE_DIR;
	if (directory === undefined) return;
	try {
		if (isAbsolute(directory) && statSync(directory).isDirectory()) return;
	} catch {
		// Give the same configuration error for every inaccessible path.
	}
	throw new Error(
		"DBVISION_SQLITE_DIR must be an absolute path to an existing directory.",
	);
}

const factories: {
	[E in Engine]?: DriverFactory<ConnectionSettings & { engine: E }>;
} = {
	postgres: createPostgresDriver,
	sqlite: (settings) => {
		const directory = process.env.DBVISION_SQLITE_DIR;
		if (directory === undefined)
			throw new DriverError(
				"permission",
				"SQLite requires DBVISION_SQLITE_DIR.",
			);
		return createSqliteDriver(settings, directory, dataDirectory());
	},
	mysql: createMysqlDriver,
	mssql: createMssqlDriver,
};

export function availableEngines(): Engine[] {
	return (Object.keys(factories) as Engine[]).filter(
		(engine) =>
			engine !== "sqlite" || process.env.DBVISION_SQLITE_DIR !== undefined,
	);
}

export function createDriver<E extends Engine>(
	settings: ConnectionSettings & { engine: E },
) {
	const factory = factories[settings.engine];
	if (!Object.hasOwn(factories, settings.engine) || !factory)
		throw new Error(`No database driver is available for ${settings.engine}`);
	return factory(settings);
}
