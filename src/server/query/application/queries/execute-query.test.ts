import { expect, it, vi } from "vitest";
import { stubDriver } from "../../../testing/stub-driver.ts";
import { executeQuery } from "./execute-query.ts";

it("opens the user's connection with the server-assigned origin and client", async () => {
	const execute = vi.fn(async () => ({
		columns: [],
		rows: [],
		truncated: false,
	}));
	const openDriver = vi.fn(async () => ({ ...stubDriver(), execute }));
	const scope = {
		userId: "owner",
		connectionId: "target",
		origin: "mcp",
		clientId: "verified-client",
	} as const;

	const clock = vi.fn().mockReturnValueOnce(100).mockReturnValueOnce(112.4);

	const result = await executeQuery(
		openDriver,
		{ ...scope, sql: "SELECT 1", maxRows: 20, timeoutMs: 1500 },
		clock,
	);

	expect(openDriver).toHaveBeenCalledExactlyOnceWith(scope);
	expect(execute).toHaveBeenCalledExactlyOnceWith("SELECT 1", {
		maxRows: 20,
		timeoutMs: 1500,
	});
	expect(result).toMatchObject({ truncated: false, durationMs: 12 });
});

it("returns a discriminated error when the connection is missing", async () => {
	const openDriver = vi.fn(async () => undefined);

	const result = await executeQuery(
		openDriver,
		{
			userId: "owner",
			connectionId: "missing",
			origin: "sql-editor",
			sql: "SELECT 1",
			maxRows: 20,
			timeoutMs: 1500,
		},
		() => 0,
	);

	expect(result).toEqual({ error: "connection-not-found" });
});
