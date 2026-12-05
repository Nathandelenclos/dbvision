import { expect, it, vi } from "vitest";
import {
	DriverError,
	type ResultSet,
} from "../../target-databases/domain/port.ts";
import { stubDriver } from "../../testing/stub-driver.ts";
import { auditedDriver } from "./audited-driver.ts";
import type { ExecutionInput } from "./commands/record-execution.ts";

const scope = {
	userId: "ada",
	connectionId: "shop",
	origin: "sql-editor",
} as const;
const result: ResultSet = { columns: [], rows: [[1]], truncated: true };
const options = { timeoutMs: 2000, maxRows: 100 };

it("records a completed execution before delivering any result", async () => {
	const pending = Promise.withResolvers<ResultSet>();
	const execute = vi.fn(() => pending.promise);
	const record = vi.fn<(entry: ExecutionInput) => void>();
	const driver = auditedDriver({ ...stubDriver(), execute }, scope, record);
	const delivery = driver.execute("SELECT 1", options).then((value) => {
		expect(record).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				...scope,
				operation: "execute",
				status: "ok",
				rowCount: 1,
				truncated: true,
				createdAt: expect.any(Date),
				durationMs: expect.any(Number),
				statement: "SELECT 1",
			}),
		);
		return value;
	});
	expect(record).not.toHaveBeenCalled();
	pending.resolve(result);
	expect(await delivery).toBe(result);
	expect(execute).toHaveBeenCalledExactlyOnceWith("SELECT 1", options);
});

it.each([
	[new DriverError("syntax", "engine diagnostic"), "syntax"],
	[new Error("unexpected"), "other"],
] as const)(
	"records the stable error code %j and preserves the original error",
	async (error, code) => {
		const record = vi.fn<(entry: ExecutionInput) => void>();
		const execute = vi.fn().mockRejectedValue(error);
		const driver = auditedDriver({ ...stubDriver(), execute }, scope, record);
		await expect(driver.execute("SELECT 1", options)).rejects.toBe(error);
		expect(record).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				status: "error",
				errorCode: code,
				rowCount: null,
				truncated: null,
			}),
		);
		expect(JSON.stringify(record.mock.calls)).not.toContain(error.message);
	},
);

it.each([true, false])(
	"fails closed if the log write fails (driver succeeds: %s)",
	async (succeeds) => {
		using log = vi.spyOn(console, "error").mockImplementation(() => {});
		const record = vi.fn(() => {
			throw new Error("local storage diagnostic");
		});
		const execute = succeeds
			? vi.fn().mockResolvedValue(result)
			: vi
					.fn()
					.mockRejectedValue(new DriverError("timeout", "engine diagnostic"));
		const driver = auditedDriver({ ...stubDriver(), execute }, scope, record);
		await expect(driver.execute("SELECT 1", options)).rejects.toMatchObject({
			name: "ExecutionAuditError",
			message: "Could not record database execution.",
		});
		const diagnostic = succeeds
			? { errorName: "ExecutionAuditError" }
			: {
					errorName: "ExecutionAuditError",
					driverErrorName: "DriverError",
					driverErrorCode: "timeout",
				};
		expect(log).toHaveBeenCalledExactlyOnceWith(
			"Execution log write failed",
			diagnostic,
		);
		expect(record).toHaveBeenCalledOnce();
	},
);

it("passes through test and close without recording either call", async () => {
	const raw = stubDriver();
	const record = vi.fn();
	const driver = auditedDriver(raw, scope, record);
	await driver.test();
	await driver.close();
	expect(raw.test).toHaveBeenCalledOnce();
	expect(raw.close).toHaveBeenCalledOnce();
	expect(record).not.toHaveBeenCalled();
});
