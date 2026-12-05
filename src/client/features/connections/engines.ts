import type { Engine } from "./form-settings.ts";

export const engineDetails = {
	postgres: { label: "PostgreSQL", kind: "server", port: "5432" },
	mysql: { label: "MySQL", kind: "server", port: "3306" },
	mssql: {
		label: "SQL Server",
		kind: "server",
		port: "1433",
		notice:
			"Use a SQL Server login with SELECT permissions or db_datareader membership in the target database. A db_datareader member can create a sequence in the db_datareader schema from another client. That permission cannot change table data.",
	},
	sqlite: { label: "SQLite", kind: "file", port: "" },
} as const satisfies Record<
	Engine,
	{ label: string; kind: "server" | "file"; port: string; notice?: string }
>;
