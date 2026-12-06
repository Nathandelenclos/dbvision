import { describe, expect, it, vi } from "vitest";
import { stubDriver } from "../../../testing/stub-driver.ts";
import { cappedQueries } from "../limits.ts";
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

describe("on an instance that caps queries", () => {
	const request = {
		userId: "visitor",
		connectionId: "shop",
		origin: "sql-editor",
		sql: "SELECT 1",
		maxRows: 1000,
		timeoutMs: 30_000,
	} as const;
	const rows = { columns: [], rows: [[1], [2], [3]], truncated: false };

	function capped(concurrency: number) {
		return cappedQueries({
			maxRows: 100,
			timeoutMs: 2000,
			concurrency,
			trim: (result) => ({
				...result,
				rows: result.rows.slice(0, 2),
				truncated: true,
			}),
		});
	}

	it("lowers the requested limits to the caps and trims the result", async () => {
		const execute = vi.fn(async () => rows);

		const result = await executeQuery(
			async () => ({ ...stubDriver(), execute }),
			request,
			() => 0,
			capped(1),
		);

		expect(execute).toHaveBeenCalledExactlyOnceWith("SELECT 1", {
			maxRows: 100,
			timeoutMs: 2000,
		});
		expect(result).toMatchObject({ rows: [[1], [2]], truncated: true });
	});

	it("keeps a requested limit that is under the cap", async () => {
		const execute = vi.fn(async () => rows);

		await executeQuery(
			async () => ({ ...stubDriver(), execute }),
			{ ...request, maxRows: 5, timeoutMs: 1000 },
			() => 0,
			capped(1),
		);

		expect(execute).toHaveBeenCalledExactlyOnceWith("SELECT 1", {
			maxRows: 5,
			timeoutMs: 1000,
		});
	});

	it("refuses a statement beyond the concurrent limit before it opens the driver", async () => {
		const caps = capped(1);
		const running = Promise.withResolvers<typeof rows>();
		const first = executeQuery(
			async () => ({ ...stubDriver(), execute: () => running.promise }),
			request,
			() => 0,
			caps,
		);
		const openDriver = vi.fn();

		await expect(
			executeQuery(openDriver, request, () => 0, caps),
		).resolves.toEqual({ error: "too-many-queries" });
		expect(openDriver).not.toHaveBeenCalled();

		running.resolve(rows);
		await first;
	});

	it.each([
		["a statement ends", async () => rows],
		[
			"a statement fails",
			async () => {
				throw new Error("statement failed");
			},
		],
		["the connection is missing", undefined],
	])("takes the next statement once %s", async (_outcome, execute) => {
		const caps = capped(1);
		await executeQuery(
			async () => execute && { ...stubDriver(), execute },
			request,
			() => 0,
			caps,
		).catch(() => {});
		const next = vi.fn(async () => rows);

		await executeQuery(
			async () => ({ ...stubDriver(), execute: next }),
			request,
			() => 0,
			caps,
		);

		expect(next).toHaveBeenCalledOnce();
	});
});
