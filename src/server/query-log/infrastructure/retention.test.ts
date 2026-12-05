import { expect, it, vi } from "vitest";
import { executionLogDays, startExecutionRetention } from "./retention.ts";

const dayMs = 86_400_000;

it.each([
	[undefined, 30],
	["1", 1],
	["3650", 3650],
] as const)("accepts retention %s as %i days", (input, days) => {
	expect(executionLogDays(input)).toBe(days);
});

it.each(["", "0", "3651", "1.5", "1e2", "-3", " 30"])(
	"rejects invalid retention %j",
	(input) => {
		expect(() => executionLogDays(input)).toThrow(
			/DBVISION_EXECUTION_LOG_DAYS/,
		);
	},
);

it("sweeps at startup and retries at the next daily interval after an error", async () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(60 * dayMs));
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const purge = vi
			.fn<Parameters<typeof startExecutionRetention>[0]>()
			.mockReturnValue(0);
		purge.mockImplementationOnce(() => {
			throw new Error("row contents");
		});

		startExecutionRetention(purge, 30);
		await vi.advanceTimersByTimeAsync(dayMs);

		expect(purge.mock.calls).toEqual([
			[new Date(30 * dayMs), 500],
			[new Date(31 * dayMs), 500],
		]);
		expect(log.mock.calls).toEqual([["Execution log retention sweep failed"]]);
	} finally {
		log.mockRestore();
		vi.useRealTimers();
	}
});
