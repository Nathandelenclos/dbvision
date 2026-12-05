import type { Engine } from "./form-settings.ts";

export const engineDetails = {
	postgres: { label: "PostgreSQL", kind: "server", port: "5432" },
	mysql: { label: "MySQL", kind: "server", port: "3306" },
	mssql: { label: "SQL Server", kind: "server", port: "1433" },
	sqlite: { label: "SQLite", kind: "file", port: "" },
} as const satisfies Record<
	Engine,
	{ label: string; kind: "server" | "file"; port: string }
>;
