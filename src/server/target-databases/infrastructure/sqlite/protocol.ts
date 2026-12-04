import type { DriverErrorCode } from "../../domain/errors.ts";
import type {
	DatabaseStructure,
	PageRequest,
	ResultSet,
	TableRef,
} from "../../domain/port.ts";

export type Operation =
	| { kind: "test" }
	| { kind: "introspect" }
	| { kind: "page"; table: TableRef; page: PageRequest }
	| { kind: "execute"; sql: string; maxRows: number };

export type Results = {
	test: null;
	introspect: DatabaseStructure;
	page: ResultSet;
	execute: ResultSet;
};

export type Request = {
	file: string;
	directory: string;
	dataDirectory: string;
	operation: Operation;
	timeoutMs: number;
};

export type Reply = (
	| { ok: true; value: Results[keyof Results] }
	| { ok: false; code: DriverErrorCode; message: string }
) & { recycle?: boolean };
