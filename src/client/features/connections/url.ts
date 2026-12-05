import { engineDetails } from "./engines.ts";
import { type FormFields, sqliteFile } from "./form-settings.ts";

const serverSchemes = {
	"postgres:": "postgres",
	"postgresql:": "postgres",
	"mysql:": "mysql",
	"mariadb:": "mysql",
	"mssql:": "mssql",
	"sqlserver:": "mssql",
} as const;

const sslModes = new Map<string, FormFields["ssl"]>([
	["disable", "disable"],
	["disabled", "disable"],
	["require", "require"],
	["required", "require"],
	["verify-ca", "verify-full"],
	["verify-full", "verify-full"],
	["verify_identity", "verify-full"],
]);

/** Returns only the interpreted fields; parsing errors contain no part of the URL. */
export function parseConnectionUrl(input: string) {
	try {
		const trimmed = input.trim();
		const url = new URL(trimmed);
		if (url.protocol === "sqlite:" || url.protocol === "file:") {
			// Check before URL normalizes dot segments or converts file URL backslashes.
			const match = /^(?:sqlite|file):(?:\/\/\/|\/)?([^/\\?#]+)$/i.exec(
				trimmed,
			);
			if (!match?.[1]) return;
			// A URL carries one file name; a path with separators is typed in the field instead.
			const name = decodeURIComponent(match[1]);
			if (/[/\\:]/.test(name)) return;
			const file = sqliteFile.safeParse(name);
			if (file.success) return { engine: "sqlite" as const, file: file.data };
			return;
		}

		if (!Object.hasOwn(serverSchemes, url.protocol) || !url.hostname) return;
		const engine = serverSchemes[url.protocol as keyof typeof serverSchemes];
		const port = url.port || engineDetails[engine].port;
		if (port === "0") return;
		const ssl = readSslMode(url.searchParams);
		if (!ssl) return;
		return {
			engine,
			port,
			ssl,
			host: url.hostname.replace(/^\[|\]$/g, "").toLowerCase(),
			database: decodeURIComponent(url.pathname.slice(1)),
			user: decodeURIComponent(url.username),
			password: decodeURIComponent(url.password),
		};
	} catch {
		return;
	}
}

function readSslMode(params: URLSearchParams): FormFields["ssl"] | undefined {
	const modes = [...params.getAll("sslmode"), ...params.getAll("ssl-mode")];
	const encrypt = params.getAll("encrypt");
	if (modes.length + encrypt.length > 1) return;
	if (modes[0] !== undefined) return sslModes.get(modes[0].toLowerCase());
	const encryption = encrypt[0]?.toLowerCase();
	if (encryption === undefined || encryption === "false") return "disable";
	if (encryption === "true") return "verify-full";
}
