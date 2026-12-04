import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { DriverError } from "../../domain/errors.ts";

function contains(directory: string, file: string): boolean {
	const fromDirectory = relative(directory, file);
	return (
		!isAbsolute(fromDirectory) &&
		fromDirectory !== ".." &&
		!fromDirectory.startsWith(`..${sep}`)
	);
}

export function resolveSqliteFile(
	file: string,
	directory: string,
	dataDirectory: string,
): string {
	if (file.includes("\0"))
		throw new DriverError("permission", "A SQLite path cannot contain NUL.");

	const candidate = resolve(directory, file);
	if (!contains(directory, candidate)) {
		throw new DriverError(
			"permission",
			"The SQLite file is outside DBVISION_SQLITE_DIR.",
		);
	}

	try {
		const root = realpathSync.native(directory);
		const realFile = realpathSync.native(candidate);
		if (!contains(root, realFile)) {
			throw new DriverError(
				"permission",
				"The SQLite file is outside DBVISION_SQLITE_DIR.",
			);
		}
		if (contains(realpathSync.native(dataDirectory), realFile)) {
			throw new DriverError(
				"permission",
				"The SQLite file is inside DBVISION_DATA_DIR.",
			);
		}
		if (!statSync(realFile).isFile()) {
			throw new DriverError(
				"permission",
				"The SQLite path must be a regular file.",
			);
		}
		// better-sqlite3 trims filenames before open. Never open a different path than we checked.
		if (realFile.trim() !== realFile) {
			throw new DriverError(
				"permission",
				"The SQLite path cannot end in whitespace.",
			);
		}
		return realFile;
	} catch (error) {
		if (error instanceof DriverError) throw error;
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "EACCES" || code === "EPERM") {
			throw new DriverError("permission", "The SQLite path is not accessible.");
		}
		throw new DriverError(
			"connection",
			"Cannot resolve the SQLite file or its configured directories.",
		);
	}
}
