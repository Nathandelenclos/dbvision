import { expect, it, vi } from "vitest";
import { stubDriver } from "../../../testing/stub-driver.ts";
import { executeQuery } from "./execute-query.ts";

it("opens the user's connection with the server-assigned SQL editor origin", async () => {
	const execute = vi.fn(async () => ({
		columns: [],
		rows: [],
		truncated: false,
	}));
	const openDriver = vi.fn(async () => ({ ...stubDriver(), execute }));
	const scope = { userId: "owner", connectionId: "target" };

	await executeQuery(openDriver, {
		...scope,
		sql: "SELECT 1",
		maxRows: 20,
		timeoutMs: 1500,
	});

	expect(openDriver).toHaveBeenCalledExactlyOnceWith({
		...scope,
		origin: "sql-editor",
	});
	expect(execute).toHaveBeenCalledExactlyOnceWith("SELECT 1", {
		maxRows: 20,
		timeoutMs: 1500,
	});
});
