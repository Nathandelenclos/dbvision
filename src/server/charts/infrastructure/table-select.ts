import type { Engine, TableRef } from "../../target-databases/domain/port.ts";

export function selectTable(engine: Engine, table: TableRef): string {
	const [open, close] =
		engine === "mssql"
			? ["[", "]"]
			: engine === "mysql"
				? ["`", "`"]
				: ['"', '"'];
	const identifier = (name: string) =>
		open + name.replaceAll(close, close + close) + close;

	return `SELECT * FROM ${identifier(table.schema)}.${identifier(table.name)}`;
}
