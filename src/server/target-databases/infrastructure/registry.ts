import type {
	ConnectionSettings,
	DriverFactory,
	Engine,
} from "../domain/port.ts";
import { createPostgresDriver } from "./postgres/driver.ts";

const factories: {
	[E in Engine]?: DriverFactory<ConnectionSettings & { engine: E }>;
} = {
	postgres: createPostgresDriver,
};

export function availableEngines(): Engine[] {
	return Object.keys(factories) as Engine[];
}

export function createDriver<E extends Engine>(
	settings: ConnectionSettings & { engine: E },
) {
	const factory = factories[settings.engine];
	if (!Object.hasOwn(factories, settings.engine) || !factory)
		throw new Error(`No database driver is available for ${settings.engine}`);
	return factory(settings);
}
