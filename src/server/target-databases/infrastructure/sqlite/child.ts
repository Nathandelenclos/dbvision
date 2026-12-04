import Database from "better-sqlite3";
import { DriverError, type DriverErrorCode } from "../../domain/errors.ts";
import { execute } from "./execute.ts";
import { readStructure } from "./introspection.ts";
import { pageQuery } from "./page.ts";
import { resolveSqliteFile } from "./paths.ts";
import type { Operation, Reply, Request } from "./protocol.ts";

function perform(db: Database.Database, operation: Operation) {
	switch (operation.kind) {
		case "test":
			db.prepare("SELECT name FROM main.sqlite_master LIMIT 1").get();
			return null;
		case "introspect":
			return readStructure(db);
		case "page": {
			const { text, values } = pageQuery(operation.table, operation.page);
			return execute(db, text, operation.page.limit, values);
		}
		case "execute":
			return execute(db, operation.sql, operation.maxRows);
	}
}

function errorCode(error: unknown): DriverErrorCode {
	if (error instanceof DriverError) return error.code;
	if (!(error instanceof Database.SqliteError)) return "other";
	const base = error.code.split("_")[1];
	switch (base) {
		case "CANTOPEN":
		case "CORRUPT":
		case "IOERR":
		case "NOTADB":
			return "connection";
		case "READONLY":
			return "read-only";
		case "BUSY":
		case "INTERRUPT":
		case "LOCKED":
			return "timeout";
		case "AUTH":
		case "PERM":
			return "permission";
		case "ERROR":
			return error.message === "not authorized" ? "permission" : "syntax";
		default:
			return "other";
	}
}

function hasPersistentChanges(db: Database.Database) {
	try {
		const options = { simple: true };
		return Boolean(
			db.pragma("hard_heap_limit", options) ||
				db.pragma("soft_heap_limit", options) ||
				db.pragma("temp_store_directory", options) ||
				db.pragma("data_store_directory", options),
		);
	} catch {
		// Lowering the native heap limit can prevent even a diagnostic query from preparing.
		return true;
	}
}

export function handleSqliteRequest(request: Request): Reply {
	const { file, directory, dataDirectory, timeoutMs, operation } = request;
	let db: Database.Database | undefined;
	let reply: Reply;
	let recycle = false;
	try {
		const realFile = resolveSqliteFile(file, directory, dataDirectory);
		db = new Database(realFile, {
			readonly: true,
			fileMustExist: true,
			timeout: timeoutMs,
		});
		db.pragma("query_only = ON");
		reply = { ok: true, value: perform(db, operation) };
	} catch (error) {
		reply = {
			ok: false,
			code: errorCode(error),
			message:
				error instanceof Error ? error.message : "The SQLite operation failed.",
		};
	} finally {
		if (db) {
			// A few PRAGMAs change SQLite process globals at prepare time, even on failure.
			recycle = operation.kind === "execute" && hasPersistentChanges(db);
			db.close();
		}
	}
	return { ...reply, recycle };
}

if (import.meta.main) {
	process.on("message", (request: Request) =>
		process.send?.(handleSqliteRequest(request)),
	);
}
