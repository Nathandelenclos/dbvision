import { setImmediate } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { startUnusedClientRetention } from "./retention.ts";

const dayMs = 86_400_000;

it("does not keep the process alive", () => {
	vi.useFakeTimers();
	const interval = vi.spyOn(globalThis, "setInterval");
	try {
		startUnusedClientRetention(() => 0);
		expect(interval.mock.results[0]?.value.hasRef()).toBe(false);
	} finally {
		interval.mockRestore();
		vi.useRealTimers();
	}
});

it("does not overlap an ongoing sweep", async () => {
	vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
	vi.setSystemTime(new Date(60 * dayMs));
	try {
		const purge = vi.fn().mockReturnValueOnce(500).mockReturnValue(0);
		startUnusedClientRetention(purge);

		vi.advanceTimersByTime(dayMs);
		expect(purge.mock.calls).toEqual([[new Date(59 * dayMs), 500]]);

		await setImmediate();
		vi.advanceTimersByTime(dayMs);
		expect(purge.mock.calls).toEqual([
			[new Date(59 * dayMs), 500],
			[new Date(59 * dayMs), 500],
			[new Date(61 * dayMs), 500],
		]);
	} finally {
		vi.useRealTimers();
	}
});

it("sweeps at startup, keeps clients under 24 hours old and retries daily after an error", async () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(60 * dayMs));
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const purge = vi
			.fn<Parameters<typeof startUnusedClientRetention>[0]>()
			.mockReturnValue(0);
		purge.mockImplementationOnce(() => {
			throw new Error("client name and redirect URI");
		});

		startUnusedClientRetention(purge);
		await vi.advanceTimersByTimeAsync(dayMs);

		expect(purge.mock.calls).toEqual([
			[new Date(59 * dayMs), 500],
			[new Date(60 * dayMs), 500],
		]);
		expect(log.mock.calls).toEqual([["OAuth client retention sweep failed"]]);
	} finally {
		log.mockRestore();
		vi.useRealTimers();
	}
});
