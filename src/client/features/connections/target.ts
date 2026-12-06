import { engineDetails } from "./engines.ts";
import type { SavedConnection } from "./form-settings.ts";

type Target = Pick<
	SavedConnection,
	"engine" | "host" | "port" | "database" | "file"
>;

export function engineLabel(engine: SavedConnection["engine"]) {
	return engineDetails[engine].label;
}

/** Where the connection points: `host:port/database` for a server, the file for SQLite. */
export function describeTarget({ file, host, port, database }: Target) {
	if (file) return file;
	const address = port ? `${host ?? ""}:${port}` : (host ?? "");
	return database ? `${address}/${database}` : address;
}

/** One phrase for the status bar and the connection switcher. */
export function describeConnection(connection: Target) {
	const target = describeTarget(connection);
	const label = engineLabel(connection.engine);
	return connection.file ? `${label} file ${target}` : `${label} at ${target}`;
}
