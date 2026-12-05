import type sql from "mssql";
import { afterEach, expect, it, vi } from "vitest";
import { createPermissionCheck } from "./grants.ts";

afterEach(() => vi.restoreAllMocks());

it("shares an in-flight check and refreshes the verdict after one minute", async () => {
	const batch = vi
		.fn()
		.mockResolvedValueOnce({ recordset: [] })
		.mockResolvedValue({
			recordset: [
				{ scope: "schema", securable: "[accounts]", permission: "CONTROL" },
			],
		});
	const pool = { request: () => ({ batch }) } as unknown as sql.ConnectionPool;
	const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
	const check = createPermissionCheck(pool);
	await Promise.all([check(), check(true)]);
	clock.mockReturnValue(69_999);
	await check();
	expect(batch).toHaveBeenCalledOnce();
	clock.mockReturnValue(70_000);
	const refusal = {
		code: "permission",
		message: expect.stringContaining("CONTROL on schema [accounts]"),
	};
	await expect(check()).rejects.toMatchObject(refusal);
	await expect(check()).rejects.toMatchObject(refusal);
	expect(batch).toHaveBeenCalledTimes(2);
});

it("retries after a failed catalog request and forces a fresh test probe", async () => {
	const error = new Error("Cannot read the catalog");
	const batch = vi
		.fn()
		.mockRejectedValueOnce(error)
		.mockResolvedValue({ recordset: [] });
	const pool = { request: () => ({ batch }) } as unknown as sql.ConnectionPool;
	const check = createPermissionCheck(pool);
	await expect(check()).rejects.toBe(error);
	await expect(check()).resolves.toBeUndefined();
	await check(true);
	expect(batch).toHaveBeenCalledTimes(3);
});
